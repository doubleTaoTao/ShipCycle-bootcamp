"""Spec workflow contracts: three step outputs, gates, prompts, assembly and confirmation.

Model output is untrusted text. `validate_step` never raises: every problem becomes a
field-level error {"loc": [...], "msg": "..."} so the engine can feed it back to the
model and retry, or hand the run off to a human when the budget is spent.
"""
import hashlib
import json
from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel, Field, ValidationError, field_validator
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


class Contract(BaseModel):
    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"]
    path: str = Field(pattern=r"^/")
    summary: str = Field(min_length=1, max_length=200)
    request: RequestSpec = Field(default_factory=RequestSpec)
    response: ResponseSpec
    errors: list[ErrorItem] = Field(min_length=1)


class AnalyzeOutput(BaseModel):
    user_story: str = Field(min_length=10, max_length=1000)
    acceptance_criteria: list[str] = Field(min_length=3, max_length=12)
    open_questions: list[str] = Field(default_factory=list)
    citations: list[int]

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
    citations: list[int]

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
    evidence_refs: list[int] = Field(default_factory=list)
    suggestion: str = ""


class ReviewOutput(BaseModel):
    verdict: Literal["approve", "changes_requested"]
    summary: str
    issues: list[ReviewIssue] = Field(default_factory=list)
    citations: list[int]


MODELS: dict[str, type[BaseModel]] = {"analyze": AnalyzeOutput, "design": DesignOutput, "review": ReviewOutput}


@dataclass
class GateResult:
    passed: bool
    errors: list[dict] = field(default_factory=list)
    output: dict | None = None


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


def validate_step(step_key: str, raw: str | None, evidence_count: int) -> GateResult:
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
    output = model.model_dump()
    errors: list[dict] = []
    _check_citations(output.get("citations") or [], ["citations"], evidence_count, errors)
    if step_key == "review":
        for i, issue in enumerate(output.get("issues") or []):
            refs = issue.get("evidence_refs") or []
            if refs:
                _check_citations(refs, ["issues", i, "evidence_refs"], evidence_count, errors)
        blockers = blocking_issues(output)
        if output.get("verdict") == "approve" and blockers:
            errors.append({"loc": ["verdict"], "msg": f"评审结论为 approve，但存在 {len(blockers)} 个阻断问题"})
        elif output.get("verdict") == "changes_requested" or blockers:
            errors.append({"loc": ["verdict"], "msg": f"评审未通过：存在 {len(blockers)} 个阻断问题"})
    return GateResult(not errors, errors, output)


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


# 复审限定范围：不给这条规则时，真实模型每轮都会从头挑出新的 blocker，修订永远不收敛
RE_REVIEW_RULE = (
    "这是修订后的复审。先逐条核对上面的阻断问题是否已在本轮设计中解决：已解决的不再列出，"
    "未解决的继续标为 blocker。只有本轮设计修改新引入的严重缺陷才能新标 blocker；"
    "上一轮已存在但当时未指出的问题，最高标为 major。")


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


ANALYZE_SYSTEM = """你是资深需求分析师，负责把业务需求整理成可交给研发和测试直接使用的规格。
只输出 json，不要输出任何解释。

字段要求：
- user_story：字符串，固定句式「作为<具体角色>，我希望<可观察的能力>，以便<业务价值>」，只写一个故事。
- acceptance_criteria：字符串数组，3~12 条，每条格式
  「【类别】场景名：假如<前置条件>，当<操作>，那么<可验证的结果>」；
  类别取值 正常、边界、异常、权限、并发、数据一致性、可观测，
  必须至少覆盖 正常、边界、异常 三类；结果写清具体数值、HTTP 状态码或错误码。
- open_questions：字符串数组，需求中需要人工确认的问题，没有就输出 []。
- citations：整数数组，至少 1 个，取值必须是下方证据包里的【证据 n】编号。

输出示例（仅示意格式）：
{"user_story": "作为客服专员，我希望……，以便……",
 "acceptance_criteria": ["【正常】……：假如……，当……，那么……",
                         "【边界】……", "【异常】……"],
 "open_questions": ["……"], "citations": [1]}"""

DESIGN_SYSTEM = """你是资深后端架构师，负责把需求分析结果设计成一份可实现的接口契约。只输出 json，不要输出任何解释。

字段要求：
- contract.method：GET / POST / PUT / PATCH / DELETE 之一。
- contract.path：以 / 开头，使用复数名词，例如 /api/v1/refunds。
- contract.summary：一句话说明接口用途。
- contract.request：{path_params, query_params, body}，每项为
  {name, type, required, description} 的数组；没有就输出 []。
- contract.response：{status, body}，status 取 200~299；body 至少 1 项，
  每项 {name, type, required, description}。
- contract.errors：至少 1 项，每项 {code, http_status, when}；
  code 为大写下划线（如 REFUND_AMOUNT_EXCEEDED），http_status 取 400~599。
- tasks：字符串数组，3~12 条，每条格式「[类型] 描述（产出物；预估 Nh）」，
  类型取值 后端、前端、数据、测试、文档、运维。
- citations：整数数组，至少 1 个，取值必须是下方证据包里的【证据 n】编号。

输出示例（仅示意格式）：
{"contract": {"method": "POST", "path": "/api/v1/refunds", "summary": "……",
  "request": {"path_params": [], "query_params": [],
              "body": [{"name": "order_id", "type": "string", "required": true,
                        "description": "……"}]},
  "response": {"status": 201,
               "body": [{"name": "refund_id", "type": "string", "required": true,
                         "description": "……"}]},
  "errors": [{"code": "REFUND_AMOUNT_EXCEEDED", "http_status": 422, "when": "……"}]},
 "tasks": ["[后端] ……（……；预估 2h）"], "citations": [1]}"""

REVIEW_SYSTEM = """你是严格的架构评审人，对照企业规范与证据包检查接口设计与任务拆解。只输出 json，不要输出任何解释。

字段要求：
- verdict：approve 或 changes_requested。没有 blocker 级问题时才能给 approve；
  只要存在 blocker 必须给 changes_requested。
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
    return [{"role": "system", "content": SYSTEM_PROMPTS[step_key]}, {"role": "user", "content": "\n".join(lines)}]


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
    content = {
        "user_story": a.get("user_story", ""),
        "acceptance_criteria": a.get("acceptance_criteria", []),
        "open_questions": a.get("open_questions", []),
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
