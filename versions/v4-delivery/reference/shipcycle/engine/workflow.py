"""Sequential spec workflow: analyze -> design -> review, each behind a retrieval + gate.

A workflow run reuses Run (kind="workflow"). Each step has one WorkflowStep row; every
attempt (including gate failures and knowledge gaps) is kept in WorkflowStepAttempt so
the evidence behind every conclusion stays traceable. When all three steps pass, a
draft SpecPackage is assembled and the run stops at awaiting_review.
"""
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
    passed_outputs: dict[str, dict] = {}
    for key in STEP_ORDER:
        if steps[key].status == "passed":
            att = _latest_passed(s, steps[key])
            if att is not None and att.output is not None:
                passed_outputs[key] = att.output
    attempts_used = {k: 0 for k in STEP_ORDER}
    design_rounds = 0
    feedback: str | None = None
    previous_blockers: list[dict] | None = None

    while True:
        key = next((k for k in STEP_ORDER if steps[k].status != "passed"), None)
        if key is None:
            break
        step = steps[key]
        step.status = "running"
        step.started_at = step.started_at or utcnow()
        step.attempt_count += 1
        attempt_no = step.attempt_count
        attempts_used[key] += 1
        set_state(s, run, S.EXECUTING, f"步骤 {key} 第 {attempt_no} 次尝试")
        _emit_step(s, run, "workflow.step_started", {"step": key, "attempt": attempt_no})

        query = build_query(key, req_ctx, passed_outputs)
        evidence, gap_reason = retrieve_evidence(s, project=project, user=user, query=query, provider=embed_provider)
        if gap_reason is not None:
            s.add(WorkflowStepAttempt(step_id=step.id, attempt=attempt_no, status="gap", feedback=feedback, query=query,
                                      evidence=[], output=None, raw_output=None,
                                      gate={"passed": False, "errors": []}))
            step.status = "gap"
            step.finished_at = utcnow()
            _emit_step(s, run, "workflow.step_gap", {"step": key, "query": query, "reason": gap_reason})
            set_state(s, run, S.VERIFYING, f"步骤 {key} 证据检索：知识缺口")
            set_state(s, run, S.HANDED_OFF, f"知识缺口：步骤 {key} 未找到足够相关的资料（{gap_reason}）")
            return

        messages = build_messages(key, req_ctx, passed_outputs, evidence, feedback, previous_blockers)
        resp = provider.complete(messages, json_mode=True)
        DbRecorder(s, run, provider.name, provider.model, STEP_SEQ[key]).model_call(attempt_no, resp)
        _add_tokens(run, resp.prompt_tokens, resp.completion_tokens)
        set_state(s, run, S.VERIFYING, f"步骤 {key} 门禁校验")
        gate = validate_step(key, resp.content, len(evidence))
        s.add(WorkflowStepAttempt(step_id=step.id, attempt=attempt_no, status="passed" if gate.passed else "failed",
                                  feedback=feedback, query=query, evidence=evidence, output=gate.output,
                                  raw_output=resp.content, gate={"passed": gate.passed, "errors": gate.errors},
                                  prompt_tokens=resp.prompt_tokens, completion_tokens=resp.completion_tokens))
        run.verification = {"passed": gate.passed, "gates": [
            {"name": key, "status": "pass" if gate.passed else "fail", "errors": gate.errors}]}
        s.flush()

        if gate.passed:
            step.status = "passed"
            step.finished_at = utcnow()
            passed_outputs[key] = gate.output or {}
            feedback = None
            _emit_step(s, run, "workflow.step_passed", {"step": key, "attempt": attempt_no})
            s.commit()
            continue

        step.status = "failed"
        _emit_step(s, run, "workflow.step_failed", {"step": key, "attempt": attempt_no, "errors": gate.errors})
        blockers = blocking_issues(gate.output)
        if key == "review" and blockers:
            if design_rounds < settings.workflow_max_design_rounds:
                design_rounds += 1
                feedback = review_feedback(gate.output or {})
                previous_blockers = blockers
                _emit_step(s, run, "workflow.revision_requested",
                           {"step": "design", "round": design_rounds, "blockers": len(blockers)})
                set_state(s, run, S.FEEDBACK, f"评审提出阻断问题，退回设计修订（第 {design_rounds} 轮）")
                set_state(s, run, S.REPAIRING, "重新执行设计步骤")
                for k in ("design", "review"):
                    steps[k].status = "pending"
                    steps[k].finished_at = None
                    passed_outputs.pop(k, None)
                s.commit()
                continue
            set_state(s, run, S.FEEDBACK, "评审仍有阻断问题，修订轮次已用尽")
            set_state(s, run, S.HANDED_OFF, f"评审仍有阻断问题（已修订 {design_rounds} 轮）")
            return

        if attempts_used[key] < settings.workflow_max_attempts:
            feedback = gate_feedback(gate.errors)
            set_state(s, run, S.FEEDBACK, f"步骤 {key} 门禁未通过（{len(gate.errors)} 处），退回修正")
            set_state(s, run, S.REPAIRING, f"步骤 {key} 第 {attempt_no + 1} 次尝试")
            s.commit()
            continue
        set_state(s, run, S.HANDED_OFF,
                  f"步骤 {key} 门禁未通过，重试次数已达上限 {settings.workflow_max_attempts}")
        return

    # All three steps passed: assemble the draft spec package and stop for human confirmation.
    a_att, d_att, r_att = (_latest_passed(s, steps[k]) for k in STEP_ORDER)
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
