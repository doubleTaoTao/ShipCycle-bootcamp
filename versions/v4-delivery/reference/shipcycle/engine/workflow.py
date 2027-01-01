"""Sequential spec workflow: analyze -> design -> review, each behind a retrieval + gate.

A workflow run reuses Run (kind="workflow"). Each step has one WorkflowStep row; every
attempt (including gate failures and knowledge gaps) is kept in WorkflowStepAttempt so
the evidence behind every conclusion stays traceable. When all three steps pass, a
draft SpecPackage is assembled and the run stops at awaiting_review.
"""
import json
from dataclasses import dataclass, field

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from shipcycle.config import Settings
from shipcycle.domain.spec import (
    assemble_spec,
    blocking_issues,
    build_messages,
    build_query,
    content_hash,
    gate_feedback,
    review_feedback,
    validate_step,
)
from shipcycle.engine import states as S
from shipcycle.engine.events import emit, set_state
from shipcycle.engine.recorder import DbRecorder
from shipcycle.ids import new_id
from shipcycle.knowledge.embedding import get_embedding_provider
from shipcycle.knowledge.service import retrieve_evidence
from shipcycle.store.db import utcnow
from shipcycle.store.tables_core import Project, Requirement, User
from shipcycle.store.tables_runs import Run
from shipcycle.store.tables_specs import SpecPackage, WorkflowStep, WorkflowStepAttempt

STEP_ORDER = ("analyze", "design", "review")
STEP_SEQ = {"analyze": 1, "design": 2, "review": 3}


def _add_tokens(run: Run, p: int | None, c: int | None) -> None:
    if p is not None:
        run.prompt_tokens = (run.prompt_tokens or 0) + p
    if c is not None:
        run.completion_tokens = (run.completion_tokens or 0) + c


def _ensure_steps(s: Session, run: Run) -> dict[str, WorkflowStep]:
    steps = {st.step_key: st for st in
             s.scalars(select(WorkflowStep).where(WorkflowStep.run_id == run.id)).all()}
    for key in STEP_ORDER:
        if key not in steps:
            st = WorkflowStep(id=new_id("wst"), run_id=run.id, step_key=key, seq=STEP_SEQ[key], status="pending")
            s.add(st)
            steps[key] = st
    s.flush()
    return steps


def _latest_passed(s: Session, step: WorkflowStep) -> WorkflowStepAttempt | None:
    return s.scalar(select(WorkflowStepAttempt)
                    .where(WorkflowStepAttempt.step_id == step.id, WorkflowStepAttempt.status == "passed")
                    .order_by(WorkflowStepAttempt.attempt.desc()))


def _emit_step(s: Session, run: Run, type_: str, data: dict) -> None:
    emit(s, type_, "run", run.id, project_id=run.project_id, trace_id=run.trace_id, data=data)


def _current_refs(attempt: WorkflowStepAttempt, evidence: list[dict]) -> dict:
    """Numbers belong to one retrieval. Never reuse a number for a different chunk."""
    current = {e["chunk_id"]: e["ref"] for e in evidence if e.get("chunk_id")}
    mapping = {e["ref"]: current[e["chunk_id"]] for e in attempt.evidence or []
               if e.get("chunk_id") in current}

    def remap(refs):
        return [mapping[r] for r in refs if r in mapping]

    out = attempt.output or {}
    result = {**out, "citations": remap(out.get("citations", []))}
    if "issues" in out:
        result["issues"] = [{**issue, "evidence_refs": remap(issue.get("evidence_refs", []))}
                            for issue in out["issues"]]
    return result


@dataclass
class _History:
    """Replay committed attempts on resume, then use the same rules for new attempts."""

    revisions: int = 0
    attempts: dict[str, int] = field(default_factory=lambda: dict.fromkeys(STEP_ORDER, 0))
    errors: list[dict] = field(default_factory=list)
    blocked: WorkflowStepAttempt | None = None
    revision_origin: WorkflowStepAttempt | None = None
    prior_summary: str = ""
    inconsistent: WorkflowStepAttempt | None = None
    design: WorkflowStepAttempt | None = None
    reviewing: bool = False

    def record(self, key: str, att: WorkflowStepAttempt) -> None:
        # The first design attempt after review starts a revision, even if retrieval
        # fails. Further attempts at that design never consume another revision.
        if key == "design" and self.reviewing:
            self.revisions += 1
            self.revision_origin = self.blocked
            self.prior_summary = ""
            self.attempts["design"] = 0
            self.reviewing = False
            self.inconsistent = None
            self.errors = []
        if att.status == "gap":
            return
        self.attempts[key] += 1
        self.errors = []
        if key == "design" and att.status == "passed":
            self.design = att
            self.attempts["review"] = 0
        if key == "review":
            self.reviewing = True
        if att.status != "failed":
            return
        gate = att.gate or {}
        reason = gate.get("reason")
        if reason is None and key == "review" and att.output:
            # Before structured reasons were recorded, both a format failure
            # and a business rejection could have a populated output.
            reason = validate_step(key, json.dumps(att.output), len(att.evidence or [])).reason
        if reason == "blocked":
            if self.inconsistent is not None:
                self.prior_summary = (self.inconsistent.output or {}).get("summary", "")
            self.blocked = att
            self.inconsistent = None
        elif reason == "inconsistent_review":
            self.inconsistent = att
        else:
            self.errors = gate.get("errors", [])

    def context(self, key: str, evidence: list[dict]) -> tuple[str | None, list[dict]]:
        parts = []
        blockers = []
        if self.blocked is not None:
            review = _current_refs(self.blocked, evidence)
            blockers = blocking_issues(review)
            if key == "design":
                if self.design is not None:
                    previous = _current_refs(self.design, evidence)
                    parts.append("上次设计（保留不受影响的内容）\n" + json.dumps(previous, ensure_ascii=False))
                parts.append(review_feedback(review))
            elif key == "review":
                if self.revision_origin is not None and self.revision_origin is not self.blocked:
                    original = _current_refs(self.revision_origin, evidence)
                    parts.append("本版设计的修订依据（仅作历史背景，核对是否已解决）：\n"
                                 + json.dumps(blocking_issues(original), ensure_ascii=False))
                if self.prior_summary:
                    parts.append("此前结论矛盾的复审摘要（须重新核实）：" + self.prior_summary)
                parts.append("上次阻断评审摘要：" + review["summary"])
        if key == "review" and self.inconsistent is not None:
            review = _current_refs(self.inconsistent, evidence)
            parts.append("上一版评审的结论与严重级别不一致。只复核评审，逐条核对下列问题及证据，"
                         "保留有效建议和未解决的阻断，说明已解决项的依据，不能仅为通过而降级。"
                         "引用已按本轮证据重排，缺失的引用须重新核实。返回完整评审 JSON。\n"
                         + json.dumps(review, ensure_ascii=False))
        if self.errors:
            parts.append(gate_feedback(self.errors))
        return "\n\n".join(parts) or None, blockers


def execute_workflow(s: Session, run: Run, provider, settings: Settings) -> None:
    req = s.get(Requirement, run.input.get("requirement_id"))
    project = s.get(Project, run.project_id)
    user = s.get(User, run.initiator_id)
    req_ctx = {
        "title": req.title if req else run.input.get("title", ""),
        "raw_text": req.raw_text if req else run.input.get("raw_text", ""),
        "user_story": req.user_story if req else run.input.get("user_story"),
        "acceptance_criteria": (req.acceptance_criteria if req else run.input.get("acceptance_criteria")) or [],
    }
    embed_provider = get_embedding_provider(settings)
    steps = _ensure_steps(s, run)
    passed: dict[str, WorkflowStepAttempt] = {}
    for key in STEP_ORDER:
        if steps[key].status == "passed":
            att = _latest_passed(s, steps[key])
            if att is not None and att.output is not None:
                passed[key] = att
    history = _History()
    # Attempt counters are per step. Only the persisted IDs establish order
    # across design, review and any intervening handoffs on this run.
    rows = (select(WorkflowStep.step_key, WorkflowStepAttempt)
            .join(WorkflowStepAttempt, WorkflowStepAttempt.step_id == WorkflowStep.id)
            .where(WorkflowStep.run_id == run.id).order_by(WorkflowStepAttempt.id))
    for key, attempt in s.execute(rows):
        history.record(key, attempt)

    while True:
        key = next((k for k in STEP_ORDER if steps[k].status != "passed"), None)
        if key is None:
            break
        step = steps[key]
        step.status = "running"
        step.started_at = step.started_at or utcnow()
        step.attempt_count += 1
        attempt_no = step.attempt_count
        set_state(s, run, S.EXECUTING, f"步骤 {key} 第 {attempt_no} 次尝试")
        _emit_step(s, run, "workflow.step_started", {"step": key, "attempt": attempt_no})

        query = build_query(key, req_ctx, {k: a.output for k, a in passed.items()})
        evidence, gap_reason = retrieve_evidence(s, project=project, user=user, query=query, provider=embed_provider)
        if gap_reason is not None:
            s.add(WorkflowStepAttempt(step_id=step.id, attempt=attempt_no, status="gap", query=query,
                                      evidence=[], output=None, raw_output=None,
                                      gate={"passed": False, "errors": [], "reason": "knowledge_gap"}))
            step.status = "gap"
            step.finished_at = utcnow()
            _emit_step(s, run, "workflow.step_gap", {"step": key, "query": query, "reason": gap_reason})
            set_state(s, run, S.VERIFYING, f"步骤 {key} 证据检索：知识缺口")
            set_state(s, run, S.HANDED_OFF, f"知识缺口：步骤 {key} 未找到足够相关的资料（{gap_reason}）")
            return

        feedback, previous_blockers = history.context(key, evidence)
        passed_outputs = {k: _current_refs(a, evidence) for k, a in passed.items()}
        messages = build_messages(key, req_ctx, passed_outputs, evidence, feedback, previous_blockers)
        resp = provider.complete(messages, json_mode=True)
        DbRecorder(s, run, provider.name, provider.model, STEP_SEQ[key]).model_call(attempt_no, resp)
        _add_tokens(run, resp.prompt_tokens, resp.completion_tokens)
        set_state(s, run, S.VERIFYING, f"步骤 {key} 门禁校验")
        gate = validate_step(key, resp.content, len(evidence), req=req_ctx,
                             scope=passed_outputs.get("analyze", {}).get("scope"))
        attempt = WorkflowStepAttempt(
            step_id=step.id, attempt=attempt_no, status="passed" if gate.passed else "failed",
            feedback=feedback, query=query, evidence=evidence, output=gate.output, raw_output=resp.content,
            gate={"passed": gate.passed, "errors": gate.errors, "reason": gate.reason},
            prompt_tokens=resp.prompt_tokens, completion_tokens=resp.completion_tokens)
        s.add(attempt)
        history.record(key, attempt)
        run.verification = {"passed": gate.passed, "gates": [
            {"name": key, "status": "pass" if gate.passed else "fail", "errors": gate.errors, "reason": gate.reason}]}
        s.flush()

        if gate.passed:
            step.status = "passed"
            step.finished_at = utcnow()
            passed[key] = attempt
            _emit_step(s, run, "workflow.step_passed", {"step": key, "attempt": attempt_no})
            s.commit()
            continue

        step.status = "failed"
        _emit_step(s, run, "workflow.step_failed",
                   {"step": key, "attempt": attempt_no, "errors": gate.errors, "reason": gate.reason})
        if gate.reason == "blocked":
            if history.revisions < settings.workflow_max_design_rounds:
                design_rounds = history.revisions + 1
                _emit_step(s, run, "workflow.revision_requested",
                           {"step": "design", "round": design_rounds, "blockers": len(blocking_issues(gate.output))})
                set_state(s, run, S.FEEDBACK, f"评审提出阻断问题，退回设计修订（第 {design_rounds} 轮）")
                set_state(s, run, S.REPAIRING, "重新执行设计步骤")
                for k in ("design", "review"):
                    steps[k].status = "pending"
                    steps[k].finished_at = None
                    passed.pop(k, None)
                s.commit()
                continue
            set_state(s, run, S.FEEDBACK, "评审仍有阻断问题，修订轮次已用尽")
            set_state(s, run, S.HANDED_OFF, f"评审仍有阻断问题（已修订 {history.revisions} 轮）")
            return

        cause = "评审结论与严重级别不一致" if gate.reason == "inconsistent_review" else "输出格式或引用错误"
        if history.attempts[key] < settings.workflow_max_attempts:
            set_state(s, run, S.FEEDBACK, f"步骤 {key} {cause}，退回修正")
            set_state(s, run, S.REPAIRING, f"步骤 {key} 第 {attempt_no + 1} 次尝试")
            s.commit()
            continue
        set_state(s, run, S.HANDED_OFF,
                  f"步骤 {key} {cause}，重试次数已达上限 {settings.workflow_max_attempts}，请人工核对")
        return

    # All three steps passed: assemble the draft spec package and stop for human confirmation.
    a_att, d_att, r_att = (passed.get(k) for k in STEP_ORDER)
    content, citations = assemble_spec(a_att.output if a_att else None, d_att.output if d_att else None,
                                       r_att.output if r_att else None,
                                       (a_att.evidence if a_att else None) or [],
                                       (d_att.evidence if d_att else None) or [],
                                       (r_att.evidence if r_att else None) or [])
    max_version = s.scalar(select(func.max(SpecPackage.version))
                           .where(SpecPackage.requirement_id == run.requirement_id)) or 0
    version = max_version + 1
    spec = SpecPackage(id=new_id("spec"), project_id=run.project_id, requirement_id=run.requirement_id,
                       version=version, status="draft", workflow_run_id=run.id, content=content, citations=citations,
                       content_hash=content_hash(content), created_by=run.initiator_id)
    s.add(spec)
    s.flush()
    run.output = {"spec_id": spec.id, "spec_version": version, "content_hash": spec.content_hash}
    _emit_step(s, run, "spec.draft_created", {"spec_id": spec.id, "version": version})
    set_state(s, run, S.AWAITING_REVIEW, f"规格包 v{version} 已生成，等待人工确认")
