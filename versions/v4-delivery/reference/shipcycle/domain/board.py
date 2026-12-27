"""Board derivation: put each requirement in the lane of whoever needs to act next.

Pure function `derive()` — no database access — so the twelve rules can be unit tested
without a session. The router only queries and serializes.
"""
from dataclasses import dataclass
from datetime import UTC, datetime

from shipcycle.engine import states as S
from shipcycle.store.tables_core import ROLES

LIVE_STATES = frozenset({S.READY, S.EXECUTING, S.VERIFYING, S.FEEDBACK, S.REPAIRING})
STAGE_ORDER = ("decision", "working", "review", "delivery")
STEP_KEYS = ("analyze", "design", "review")
STEP_LABELS = {"analyze": "分析", "design": "设计", "review": "评审"}
STEP_TOTAL = len(STEP_KEYS)
KIND_PHASE = {"clarify": 1, "workflow": 3, "code": 5}


@dataclass(frozen=True)
class Next:
    """The single next action a requirement is waiting on."""

    code: str
    label: str
    tone: str
    hint: str
    min_role: str

    def out(self, actionable: bool) -> dict:
        return {"code": self.code, "label": self.label, "tone": self.tone,
                "hint": self.hint, "min_role": self.min_role, "actionable": actionable}


# code -> (label, hint, tone, min_role); dynamic labels are built in _fixed_next()
_COPY: dict[str, tuple[str, str, str, str]] = {
    "clarify": ("待澄清", "先整理问题与目标，再发起 AI 澄清", "warn", "developer"),
    "retry_clarify": ("澄清未通过", "输出不符合 Schema，修正后重新澄清", "error", "developer"),
    "accept_clarification": ("待采纳澄清", "逐条确认验收标准与任务", "accent", "developer"),
    "confirm_spec": ("待确认规格包", "确认后锁定，旧版本作废", "accent", "maintainer"),
    "start_workflow": ("待发起规格工作流", "分析 → 设计 → 评审 生成规格包草稿", "accent", "developer"),
    "retry_workflow": ("规格工作流未通过", "门禁未通过，查看步骤后重新发起", "error", "developer"),
    "start_code": ("待发起代码运行", "基于已确认的规格包执行代码任务", "accent", "developer"),
    "retry_code": ("代码运行失败", "验证未通过，查看原因后重新发起", "error", "developer"),
    "resolve_handoff": ("已转人工", "自动循环已停止，转由人工判断", "warn", "developer"),
    "review_run": ("待评审", "核对 Diff、Eval 与验证结果", "accent", "developer"),
    "none": ("已完成", "全部节点已完成", "success", "viewer"),
}


def rank(role: str | None) -> int:
    """Privilege rank; a non-member (None) ranks below viewer."""
    return ROLES.index(role) if role in ROLES else -1


def _fixed_next(code: str, label: str | None = None) -> Next:
    text, hint, tone, min_role = _COPY[code]
    return Next(code=code, label=label or text, tone=tone, hint=hint, min_role=min_role)


def _watch_next(run, step_progress: tuple[int, int] | None) -> Next:
    if run.kind == "clarify":
        return Next("watch_run", "AI 澄清中", "info", "AI 正在整理用户故事、验收标准与任务", "viewer")
    if run.kind == "workflow":
        idx, total = step_progress or (1, STEP_TOTAL)
        idx = min(max(1, idx), total)
        key = STEP_KEYS[idx - 1] if idx <= len(STEP_KEYS) else STEP_KEYS[0]
        return Next("watch_run", f"规格工作流 · {STEP_LABELS[key]} {idx}/{total}", "info",
                    "分析 → 设计 → 评审 依次通过门禁", "viewer")
    done = max(0, (run.cycle_count or 1) - 1)
    return Next("watch_run", f"代码运行 · 修复 {done}/{run.max_repairs}", "info",
                "执行 → 验证 → 修复 自动循环", "viewer")


def _epoch(value: datetime | None) -> float:
    if value is None:
        return 0.0
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.timestamp()


def derive(req, runs, specs, role: str | None, step_progress: tuple[int, int] | None = None) -> dict:
    """Return stage, phase, next, latest_run, latest_spec and updated_at for one requirement.

    `runs` are the runs linked to the requirement, `specs` its spec packages (any order).
    Cancelled runs are ignored. Nothing is mutated.
    """
    live_runs = sorted((r for r in runs if r.state != S.CANCELLED),
                       key=lambda r: _epoch(r.created_at), reverse=True)
    ordered_specs = sorted(specs, key=lambda sp: (_epoch(sp.created_at), sp.version), reverse=True)
    latest = live_runs[0] if live_runs else None
    latest_spec = ordered_specs[0] if ordered_specs else None

    def latest_of(kind: str):
        return next((r for r in live_runs if r.kind == kind), None)

    clarify, workflow, code = latest_of("clarify"), latest_of("workflow"), latest_of("code")
    active_run = next((r for r in live_runs if r.state in LIVE_STATES), None)

    stage, phase, nxt = _decide(req.status, active_run, latest, clarify, workflow, code, latest_spec, step_progress)

    run_out = None
    if latest is not None:
        running_wf = latest.kind == "workflow" and latest.state in LIVE_STATES
        idx, total = (step_progress or (None, None)) if running_wf else (None, None)
        run_out = {"id": latest.id, "number": latest.number, "kind": latest.kind, "state": latest.state,
                   "step_index": idx, "step_total": total,
                   "cycle_count": latest.cycle_count, "max_repairs": latest.max_repairs}
    spec_out = ({"id": latest_spec.id, "version": latest_spec.version, "status": latest_spec.status}
                if latest_spec is not None else None)

    stamps = [req.updated_at,
              (latest.finished_at or latest.created_at) if latest is not None else None,
              latest_spec.created_at if latest_spec is not None else None]
    updated_at = max((s for s in stamps if s is not None), key=_epoch, default=None)

    return {"stage": stage, "phase": phase, "next": nxt.out(rank(role) >= rank(nxt.min_role)),
            "latest_run": run_out, "latest_spec": spec_out, "updated_at": updated_at}


def _decide(status, active_run, latest, clarify, workflow, code, latest_spec, step_progress) -> tuple[str, int, Next]:
    # 1. machine is running — nobody has to act
    if active_run is not None:
        return "working", KIND_PHASE.get(active_run.kind, 1), _watch_next(active_run, step_progress)
    # 2. handed off to a human, unless a newer run already moved on
    if latest is not None and latest.state == S.HANDED_OFF:
        return "decision", KIND_PHASE.get(latest.kind, 1), _fixed_next("resolve_handoff")
    # 3. human review waits: clarify accept, spec confirm, code approve
    if status == "pending" and clarify is not None and clarify.state == S.AWAITING_REVIEW:
        return "review", 2, _fixed_next("accept_clarification")
    if status == "clarified" and latest_spec is not None and latest_spec.status == "draft":
        return "review", 4, _fixed_next("confirm_spec", f"待确认规格包 v{latest_spec.version}")
    if code is not None and code.state == S.AWAITING_REVIEW:
        return "review", 6, _fixed_next("review_run")
    if status == "pending":
        if clarify is not None and clarify.state == S.FAILED:
            return "decision", 1, _fixed_next("retry_clarify")
        return "decision", 1, _fixed_next("clarify")
    if status == "clarified":
        if workflow is not None and workflow.state == S.FAILED:
            return "decision", 3, _fixed_next("retry_workflow")
        return "decision", 3, _fixed_next("start_workflow")
    if status == "active":
        if code is not None and code.state == S.FAILED:
            return "decision", 5, _fixed_next("retry_code")
        return "decision", 5, _fixed_next("start_code")
    if status == "done":
        return "delivery", 7, _fixed_next("none")
    return "decision", 1, _fixed_next("clarify")


def summarize(items: list[dict]) -> dict:
    """Counts for the signal bar; `actionable` covers decision and review, `error` stays on decision."""
    out = {"decision": 0, "working": 0, "review": 0, "delivery": 0, "actionable": 0, "error": 0}
    for it in items:
        out[it["stage"]] += 1
        if it["stage"] in ("decision", "review") and it["next"]["actionable"]:
            out["actionable"] += 1
        if it["stage"] == "decision" and (it["next"]["tone"] == "error" or it["next"]["code"] == "resolve_handoff"):
            out["error"] += 1
    return out
