"""Spec workflow contracts: three step outputs, gates, prompts, assembly and confirmation.

Model output is untrusted text. `validate_step` never raises: every problem becomes a
field-level error {"loc": [...], "msg": "..."} so the engine can feed it back to the
model and retry, or hand the run off to a human when the budget is spent.
"""
import hashlib
import json
import re
from dataclasses import dataclass, field
from typing import Literal, get_args

from pydantic import BaseModel, Field, StrictInt, ValidationError, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.api.deps import api_error, ensure_member
from shipcycle.domain.clarify import TASK_TYPES
from shipcycle.engine import states as S
from shipcycle.engine.events import emit, set_state
from shipcycle.store.db import utcnow
from shipcycle.store.tables_core import Project, Requirement, User
from shipcycle.store.tables_runs import Run
from shipcycle.store.tables_specs import SpecPackage

REQUIRED_CATEGORIES = ("正常", "边界", "异常")


class SpecField(BaseModel):
    name: str = Field(min_length=1)
    type: str = Field(min_length=1)
    required: bool = True
    description: str = ""


class RequestSpec(BaseModel):
    path_params: list[SpecField] = Field(default_factory=list)
    query_params: list[SpecField] = Field(default_factory=list)
    body: list[SpecField] = Field(default_factory=list)


class ResponseSpec(BaseModel):
    status: int = Field(ge=200, le=299)
    body: list[SpecField] = Field(min_length=1)


class ErrorItem(BaseModel):
    code: str = Field(pattern=r"^[A-Z][A-Z0-9_]+$")
    http_status: int = Field(ge=400, le=599)
    when: str = Field(min_length=1)


ContractMethod = Literal["GET", "POST", "PUT", "PATCH", "DELETE"]


class Contract(BaseModel):
    method: ContractMethod
    path: str = Field(pattern=r"^/")
    summary: str = Field(min_length=1, max_length=200)
    request: RequestSpec = Field(default_factory=RequestSpec)
    response: ResponseSpec
    errors: list[ErrorItem] = Field(min_length=1)


class DeliveryScope(BaseModel):
    """Business responsibilities for the current change, distinct from code path restrictions."""

    in_scope: list[str] = Field(min_length=1)
    excluded: list[str] = Field(default_factory=list)
    upstream: list[str] = Field(default_factory=list)
    open_questions: list[str] = Field(default_factory=list)
    fixed_contract: str | None = None
    task_types: list[str] | None = None

    @field_validator("task_types")
    @classmethod
    def known_types(cls, types: list[str] | None) -> list[str] | None:
        if types is not None and (not types or not set(types).issubset(TASK_TYPES)):
            raise ValueError(f"限定交付类型时须从 {'、'.join(TASK_TYPES)} 中选择，未限定时省略")
        return types


class AnalyzeOutput(BaseModel):
    user_story: str = Field(min_length=10, max_length=1000)
    acceptance_criteria: list[str] = Field(min_length=3, max_length=12)
    open_questions: list[str] = Field(default_factory=list)
    scope: DeliveryScope | None = None
    citations: list[StrictInt]

    @field_validator("acceptance_criteria")
    @classmethod
    def criteria_are_gherkin_and_cover_categories(cls, items: list[str]) -> list[str]:
        cleaned = [s.strip() for s in items]
        if any(not s for s in cleaned):
            raise ValueError("条目不能为空")
        for i, s in enumerate(cleaned, 1):
            missing = [k for k in ("假如", "当", "那么") if k not in s]
            if missing:
                raise ValueError(f"第 {i} 条验收标准不是 假如/当/那么 格式（缺少：{'、'.join(missing)}）")
        for cat in REQUIRED_CATEGORIES:
            if not any(s.startswith(f"【{cat}】") for s in cleaned):
                raise ValueError(f"验收标准必须覆盖 正常、边界、异常 三类（缺少：{cat}）")
        return cleaned

    @field_validator("user_story")
    @classmethod
    def story_has_role_goal_benefit(cls, v: str) -> str:
        v = v.strip()
        missing = [k for k in ("作为", "我希望", "以便") if k not in v]
        if missing:
            raise ValueError(f"用户故事需包含角色、目标、价值三段（缺少：{'、'.join(missing)}）")
        return v


class DesignOutput(BaseModel):
    contract: Contract
    tasks: list[str] = Field(min_length=3, max_length=12)
    citations: list[StrictInt]

    @field_validator("tasks")
    @classmethod
    def tasks_are_typed_and_estimated(cls, items: list[str]) -> list[str]:
        cleaned = [s.strip() for s in items]
        if any(not s for s in cleaned):
            raise ValueError("条目不能为空")
        for i, s in enumerate(cleaned, 1):
            if not any(s.startswith(f"[{t}]") for t in TASK_TYPES):
                raise ValueError(f"第 {i} 条任务缺少类型前缀，应为 {'/'.join(f'[{t}]' for t in TASK_TYPES)} 之一")
            if "预估" not in s:
                raise ValueError(f"第 {i} 条任务缺少工作量预估（预估 Nh）")
        return cleaned


class ReviewIssue(BaseModel):
    severity: Literal["blocker", "major", "minor"]
    area: str
    description: str
    evidence_refs: list[StrictInt] = Field(default_factory=list)
    suggestion: str = ""


class ReviewOutput(BaseModel):
    verdict: Literal["approve", "changes_requested"]
    summary: str
    issues: list[ReviewIssue] = Field(default_factory=list)
    citations: list[StrictInt]


MODELS: dict[str, type[BaseModel]] = {"analyze": AnalyzeOutput, "design": DesignOutput, "review": ReviewOutput}


@dataclass
class GateResult:
    passed: bool
    errors: list[dict] = field(default_factory=list)
    output: dict | None = None
    reason: Literal["passed", "invalid_output", "inconsistent_review", "blocked"] = "invalid_output"


def _check_citations(refs: list, loc: list, evidence_count: int, errors: list[dict]) -> None:
    if not refs:
        errors.append({"loc": loc, "msg": "至少需要引用 1 条证据"})
        return
    for i, ref in enumerate(refs):
        if not isinstance(ref, int) or isinstance(ref, bool) or ref < 1 or ref > evidence_count:
            errors.append({"loc": [*loc, i], "msg": f"引用编号 {ref} 超出证据范围 1..{evidence_count}"})


def blocking_issues(output: dict | None) -> list[dict]:
    if not output:
        return []
    return [i for i in (output.get("issues") or []) if i.get("severity") == "blocker"]


# A model-proposed invariant is binding only when the source contains that exact, unique route.
_HTTP_ROUTE = re.compile(r"\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b(?:\s+/[\w./~%:{}-]*)?", re.ASCII)


def _check_fixed_contract(contract: dict, req: dict, scope: dict, errors: list[dict]) -> None:
    fixed = scope.get("fixed_contract")
    source = req.get("raw_text") or ""
    if not isinstance(fixed, str) or not isinstance(source, str):
        return
    if len(fixed.split()) != 2 or set(_HTTP_ROUTE.findall(source)) != {fixed}:
        return
    method, path = fixed.split()
    if method not in get_args(ContractMethod):
        return
    for field_name, expected in (("method", method), ("path", path)):
        if contract[field_name] != expected:
            errors.append({"loc": ["contract", field_name],
                           "msg": f"需求明确沿用 {fixed}，请将 {field_name} 恢复为 {expected}，保持调用边界不变"})


def validate_step(step_key: str, raw: str | None, evidence_count: int, *,
                  req: dict | None = None, scope: dict | None = None) -> GateResult:
    """Parse and validate one step's raw model text. Never raises."""
    model_cls = MODELS.get(step_key)
    if model_cls is None:
        return GateResult(False, [{"loc": [], "msg": f"未知步骤：{step_key}"}], None)
    try:
        data = json.loads(raw) if raw is not None else None
    except (json.JSONDecodeError, TypeError) as e:
        return GateResult(False, [{"loc": [], "msg": f"不是合法 JSON：{e}"}], None)
    if not isinstance(data, dict):
        return GateResult(False, [{"loc": [], "msg": "不是合法 JSON：顶层必须是对象"}], None)
    try:
        model = model_cls.model_validate(data)
    except ValidationError as e:
        return GateResult(False, [{"loc": list(err["loc"]), "msg": err["msg"]} for err in e.errors()], None)
    output = model.model_dump(exclude_none=True)
    errors: list[dict] = []
    _check_citations(output.get("citations") or [], ["citations"], evidence_count, errors)
    if step_key == "design" and scope:
        _check_fixed_contract(output["contract"], req or {}, scope, errors)
        if allowed := scope.get("task_types"):
            prefixes = tuple(f"[{t}]" for t in allowed)
            for i, task in enumerate(output["tasks"]):
                if not task.startswith(prefixes):
                    errors.append({"loc": ["tasks", i], "msg": f"本次交付仅限{'、'.join(prefixes)}，"
                                   "请移除越界任务，待确认事项留在 open_questions"})
    if step_key == "review":
        for i, issue in enumerate(output.get("issues") or []):
            refs = issue.get("evidence_refs") or []
            if refs:
                _check_citations(refs, ["issues", i, "evidence_refs"], evidence_count, errors)
    # Invalid citations must never send the design back for business revisions.
    if errors:
        return GateResult(False, errors, output)
    if step_key == "review":
        blockers = blocking_issues(output)
        verdict = output["verdict"]
        if (verdict == "changes_requested") != bool(blockers):
            msg = f"评审结论与严重级别不一致（verdict={verdict}，blocker={len(blockers)}），请逐条复核"
            return GateResult(False, [{"loc": ["verdict"], "msg": msg}], output, "inconsistent_review")
        if blockers:
            msg = f"评审未通过：存在 {len(blockers)} 个阻断问题"
            return GateResult(False, [{"loc": ["verdict"], "msg": msg}], output, "blocked")
    return GateResult(True, [], output, "passed")


def gate_feedback(errors: list[dict]) -> str:
    lines = []
    for e in errors:
        loc = ".".join(str(x) for x in e.get("loc", [])) or "整体"
        lines.append(f"- {loc}：{str(e.get('msg', '')).removeprefix('Value error, ')}")
    return ("上面的 json 没有通过格式校验，问题如下：\n" + "\n".join(lines)
            + "\n只修正这些问题，其余保持不变，重新输出完整 json。")


def _blocker_lines(blockers: list[dict]) -> list[str]:
    lines = []
    for i, b in enumerate(blockers, 1):
        refs = "、".join(str(r) for r in (b.get("evidence_refs") or [])) or "无"
        lines.append(f"{i}. [{b.get('severity')}] {b.get('area')}：{b.get('description')}"
                     f"（建议：{b.get('suggestion') or '无'}；证据：{refs}）")
    return lines


# Keep the prior review in scope without suppressing genuine safety or correctness failures.
RE_REVIEW_RULE = (
    "这是复审。先在 summary 中逐条说明原阻断是否解决及其依据。已解决的不再列为问题，"
    "未解决的保留为 blocker。通常只有本轮设计修改新引入的严重缺陷才新增阻断。"
    "如发现此前漏掉的真实风险，须说明违反的明确要求或强制规则、具体证据和严重后果，仍可阻断。"
    "不得仅因检索内容、措辞或评审角度变化而推翻已核实的职责分工。")


def review_feedback(output: dict) -> str:
    lines = _blocker_lines(blocking_issues(output))
    return ("评审提出了阻断问题，需要修改设计：\n" + "\n".join(lines)
            + "\n请修改设计，解决全部阻断问题后重新输出完整 json。")


def format_evidence(evidence: list[dict]) -> str:
    if not evidence:
        return "（无可用证据）"
    return "\n\n".join(
        f"【证据 {e['ref']}】《{e['title']}》v{e['version']} · {e['heading_path']}"
        f"（行 {e['line_start']}-{e['line_end']}）\n{e['content']}"
        for e in evidence)


def _cut(value, n: int) -> str:
    return str(value or "")[:n]


def build_query(step_key: str, req: dict, outputs: dict[str, dict]) -> str:
    """Template query per step, with every field cut so the whole query stays within 500 chars."""
    title = _cut(req.get("title"), 80)
    if step_key == "analyze":
        parts = [title, _cut(req.get("raw_text"), 200), "业务规则 验收标准 约束"]
    elif step_key == "design":
        analyze = outputs.get("analyze") or {}
        story = _cut(analyze.get("user_story") or req.get("user_story"), 120)
        acs = (analyze.get("acceptance_criteria") or req.get("acceptance_criteria") or [])[:3]
        parts = [title, story, " ".join(_cut(a, 40) for a in acs),
                 "接口 契约 路径 参数 响应 错误码 分页 数据库 字段"]
    else:
        design = outputs.get("design") or {}
        contract = design.get("contract") or {}
        tasks = (design.get("tasks") or [])[:3]
        parts = [_cut(contract.get("method"), 10), _cut(contract.get("path"), 80), _cut(contract.get("summary"), 80),
                 " ".join(_cut(t, 30) for t in tasks), "编码规范 评审 测试 错误码"]
    return " ".join(p for p in parts if p).strip()[:500]


SCOPE_RULE = """交付范围以原始需求和已采纳验收标准为准。分析结果的 scope 记录本次变更边界，
缺失时直接依据原文和已采纳内容。证据包用于约束本次工作，不能把其中描述的完整系统流程都拆成本次任务。
区分本次交付与已有调用方的职责。未明确的外部能力应列为待确认事项，不得假定已实现或要求本次新增。
原文已有的上游调用契约只作上下文，除非明确要求变更，否则原样保留方法和路径，不给内部函数虚构新接口或返回字段。
验收中标为“假设”的内容保留为待确认事项，不得当成本次任务或阻断依据。按原文及已采纳条目核对数值、单位、
边界和操作前后状态。若内容矛盾，指出冲突并留待确认，不擅自改变业务口径。
如本次工作确实违反强制规则，应指出具体冲突，交由人工裁定。仅引用当前证据包的编号。"""

ANALYZE_SYSTEM = """你是资深需求分析师，负责把业务需求整理成可交给研发和测试直接使用的规格。
只输出 json，不要输出任何解释。

字段要求：
- user_story：字符串，固定句式「作为<具体角色>，我希望<可观察的能力>，以便<业务价值>」，只写一个故事。
- acceptance_criteria：字符串数组，3~12 条，每条格式
  「【类别】场景名：假如<前置条件>，当<操作>，那么<可验证的结果>」；
  类别取值 正常、边界、异常、权限、并发、数据一致性、可观测，
  必须至少覆盖 正常、边界、异常 三类；结果写清具体数值、HTTP 状态码或错误码。
- open_questions：字符串数组，需求中需要人工确认的问题，没有就输出 []。
- scope：按原文提取四个字符串数组。in_scope 至少列出一项本次交付内容，excluded 写明确排除项，
  upstream 只写明确由上游承担的职责，open_questions 写职责尚未明确的事项。后三项无内容时填 []。
  仅当原文明确沿用唯一且不变的上游契约时，增加 scope.fixed_contract，逐字复制原文的 "METHOD /path"。
  多接口、拟变更、未指明方法或路径、含义不确定时省略此字段，禁止从示例或检索结果推断。
  原文明确限定本次只做哪些工作时，必须列出 scope.task_types 字符串数组，按交付物从
  后端、前端、数据、测试、文档、运维中选择。未限定时省略。待确认事项不属于交付物。
  验收标准只覆盖本次交付，分清调用方返回值与内部组件行为。假设单列在 open_questions。
- citations：整数数组，至少 1 个，取值必须是下方证据包里的【证据 n】编号。

输出示例（仅示意格式）：
{"user_story": "作为客服专员，我希望……，以便……",
 "acceptance_criteria": ["【正常】……：假如……，当……，那么……",
                         "【边界】……", "【异常】……"],
 "scope": {"in_scope": ["……"], "excluded": [], "upstream": [], "open_questions": [],
           "fixed_contract": null, "task_types": null},
 "open_questions": ["……"], "citations": [1]}"""

DESIGN_SYSTEM = """你是资深后端架构师，负责把需求分析结果设计成一份可实现的接口契约。只输出 json，不要输出任何解释。

只为 in_scope 内的变化编写任务。若仅修改内部逻辑，契约描述现有调用边界，
只列本次变化涉及的输入、输出和错误。scope.fixed_contract 有原文依据时按原文填写 method 和 path。
外部成功响应不等于内部函数的返回值。缺少上游字段说明时用已知的业务结果描述，不虚构标识、字段或持久化行为。
沿用响应结构且字段不详时，body 用一项可选 object 表达原有结果，在 description 注明沿用、具体结构待确认。
初稿和所有修订的任务前缀都必须符合 scope.task_types。待确认事项只放在分析的 open_questions，
不得额外拆为文档、确认或跟进任务。仅在需求明确要求独立交付文档时才安排文档任务。
任务数不足时细分已有工作，如分别列出正常、边界与异常测试，禁止为凑数量增加范围外的任务类型。
修订时保留其他已正确的设计，明确本次组件对调用方的责任，不能把外部职责搬入本次任务。

字段要求：
- contract.method：GET / POST / PUT / PATCH / DELETE 之一。
- contract.path：以 / 开头。仅在明确要求新增接口时才设计新路径。
- contract.summary：一句话说明接口用途。
- contract.request：{path_params, query_params, body}，每项为
  {name, type, required, description} 的数组；没有就输出 []。
- contract.response：{status, body}，status 取 200~299；body 至少 1 项，
  每项 {name, type, required, description}。
- contract.errors：至少 1 项，每项 {code, http_status, when}；
  code 使用原文约定的大写下划线格式，http_status 取 400~599。
- tasks：字符串数组，3~12 条，每条格式「[类型] 描述（产出物；预估 Nh）」，
  类型取值 后端、前端、数据、测试、文档、运维。
- citations：整数数组，至少 1 个，取值必须是下方证据包里的【证据 n】编号。

输出示例（仅示意结构，字段内容一律依据需求填写）：
{"contract": {"method": "GET", "path": "/items", "summary": "……",
  "request": {"path_params": [], "query_params": [],
              "body": []},
  "response": {"status": 200,
               "body": [{"name": "items", "type": "array", "required": true,
                         "description": "……"}]},
  "errors": [{"code": "INVALID_QUERY", "http_status": 422, "when": "……"}]},
 "tasks": ["[后端] ……（……；预估 2h）", "[测试] ……（……；预估 1h）", "[测试] ……（……；预估 1h）"],
 "citations": [1]}"""

REVIEW_SYSTEM = """你是严格的架构评审人，对照企业规范与证据包检查接口设计与任务拆解。只输出 json，不要输出任何解释。

逐项核对设计任务是否越界、遗漏已明确的必交内容或引入严重缺陷。仅当本次交付无法满足明确要求、
设计含实质性越界或存在违反强制规则的真实风险时标为 blocker。写明具体要求、证据、影响与修复建议。
外部职责无需在本次组件重复实现。不能只因某项外部工作未被列为任务就阻断。
核实方法和路径是否沿用原文约定，检查是否把外部响应字段或待确认的假设擅自变成本次职责。
必须同时输出四个顶层字段 verdict、summary、issues、citations。顶层 citations 必填且非空，
即使没有问题也要列出本次评审依据。issues 内的 evidence_refs 不能替代顶层 citations。

字段要求：
- verdict：根据 issues 中的 blocker 数量确定。没有 blocker 必须给 approve，即使有 major 或 minor，
  仍逐条保留这些建议。只要存在 blocker 必须给 changes_requested。输出前再次核对结论与级别。
- summary：一两句话总结评审结论。
- issues：问题数组，每项 {severity, area, description, evidence_refs, suggestion}；
  severity 取 blocker / major / minor；evidence_refs 为整数数组，
  取值必须是下方证据包里的【证据 n】编号；suggestion 给出可执行的修改建议。
- citations：整数数组，至少 1 个，取值必须是下方证据包里的【证据 n】编号。

输出示例（仅示意格式）：
{"verdict": "approve", "summary": "……",
 "issues": [{"severity": "minor", "area": "幂等", "description": "……",
             "evidence_refs": [1], "suggestion": "……"}],
 "citations": [1]}"""

SYSTEM_PROMPTS = {"analyze": ANALYZE_SYSTEM, "design": DESIGN_SYSTEM, "review": REVIEW_SYSTEM}


def build_messages(step_key: str, req: dict, outputs: dict[str, dict], evidence: list[dict],
                   feedback: str | None, previous_blockers: list[dict] | None = None) -> list[dict]:
    lines = ["## 需求信息", f"- 标题：{req.get('title', '')}", f"- 原始描述：{req.get('raw_text', '')}"]
    if req.get("user_story"):
        lines.append(f"- 已采纳澄清 · 用户故事：{req['user_story']}")
    if req.get("acceptance_criteria"):
        lines.append("- 已采纳澄清 · 验收标准：")
        lines += [f"  - {a}" for a in req["acceptance_criteria"]]
    if step_key in ("design", "review") and outputs.get("analyze"):
        lines += ["", "## 分析步骤输出", json.dumps(outputs["analyze"], ensure_ascii=False, indent=2)]
    if step_key == "review" and outputs.get("design"):
        lines += ["", "## 设计步骤输出", json.dumps(outputs["design"], ensure_ascii=False, indent=2)]
    lines += ["", "## 证据包", format_evidence(evidence)]
    if feedback:
        lines += ["", "## 上一轮反馈", feedback]
    if step_key == "review" and previous_blockers:
        lines += ["", "## 上一轮阻断问题", *_blocker_lines(previous_blockers), "", RE_REVIEW_RULE]
    system = SYSTEM_PROMPTS[step_key] + "\n\n" + SCOPE_RULE
    return [{"role": "system", "content": system}, {"role": "user", "content": "\n".join(lines)}]


def _merge_evidence(*evidence_lists: list[dict]) -> tuple[list[dict], dict[str, int]]:
    merged: list[dict] = []
    index: dict[str, int] = {}
    for evidence in evidence_lists:
        for item in evidence or []:
            cid = item.get("chunk_id")
            if cid in index:
                continue
            index[cid] = len(merged) + 1
            merged.append({**item, "ref": len(merged) + 1})
    return merged, index


def _map_refs(step_evidence: list[dict], refs: list[int] | None, index: dict[str, int]) -> list[int]:
    out: list[int] = []
    for ref in refs or []:
        if isinstance(ref, int) and 1 <= ref <= len(step_evidence):
            merged = index.get(step_evidence[ref - 1].get("chunk_id"))
            if merged is not None and merged not in out:
                out.append(merged)
    return out


def assemble_spec(analyze: dict | None, design: dict | None, review: dict | None,
                  ev_analyze: list[dict], ev_design: list[dict], ev_review: list[dict]) -> tuple[dict, list[dict]]:
    """Merge the three steps' evidence (dedupe by chunk_id, renumber 1..N) and build the spec content."""
    merged, index = _merge_evidence(ev_analyze, ev_design, ev_review)
    a, d, rv = analyze or {}, design or {}, review or {}
    issues = [{**issue, "evidence_refs": _map_refs(ev_review, issue.get("evidence_refs"), index)}
              for issue in (rv.get("issues") or [])]
    questions = a.get("open_questions", [])
    if scope_questions := (a.get("scope") or {}).get("open_questions"):
        questions = list(dict.fromkeys([*questions, *scope_questions]))
    content = {
        "user_story": a.get("user_story", ""),
        "acceptance_criteria": a.get("acceptance_criteria", []),
        "open_questions": questions,
        "contract": d.get("contract", {}),
        "tasks": d.get("tasks", []),
        "review": {"verdict": rv.get("verdict", ""), "summary": rv.get("summary", ""), "issues": issues},
        "citations": {
            "analyze": _map_refs(ev_analyze, a.get("citations"), index),
            "design": _map_refs(ev_design, d.get("citations"), index),
            "review": _map_refs(ev_review, rv.get("citations"), index),
        },
    }
    return content, merged


def content_hash(content: dict) -> str:
    return hashlib.sha256(json.dumps(content, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()


def confirm_spec(s: Session, spec: SpecPackage, user: User, project: Project) -> SpecPackage:
    """Confirm and lock a draft spec package; supersede earlier confirmed versions; activate the requirement."""
    ensure_member(s, user, project, "maintainer")
    if spec.status != "draft":
        raise api_error(409, "SPEC_NOT_DRAFT", "只有草稿状态的规格包可以确认")
    others = s.scalars(select(SpecPackage).where(SpecPackage.requirement_id == spec.requirement_id,
                                                 SpecPackage.status == "confirmed")).all()
    for other in others:
        if other.id != spec.id:
            other.status = "superseded"
    spec.status = "confirmed"
    spec.confirmed_by = user.id
    spec.confirmed_at = utcnow()
    req = s.get(Requirement, spec.requirement_id)
    if req is not None and req.status in ("pending", "clarified"):
        # 现有工作流入口仍允许未采纳澄清就生成规格；确认后需求进入 active
        req.status = "active"
    run = s.get(Run, spec.workflow_run_id)
    emit(s, "spec.confirmed", "spec_package", spec.id, project_id=project.id,
         trace_id=run.trace_id if run else None, actor_id=user.id,
         data={"requirement": req.number if req else None, "version": spec.version,
               "content_hash": spec.content_hash, "run_id": spec.workflow_run_id})
    s.flush()
    # 确认是这一轮规格工作流的人审出口
    if run is not None and run.state == S.AWAITING_REVIEW:
        set_state(s, run, S.SUCCEEDED, f"{user.name} 确认规格包 v{spec.version}", actor_id=user.id)
    return spec
