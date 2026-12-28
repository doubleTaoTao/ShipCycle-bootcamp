"""Runs: list (members only), start a code run, detail, cycles, calls, SSE events, human controls."""
import asyncio
import json
from typing import Literal

from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.api.deps import api_error, current_user, ensure_member, require_member, role_of
from shipcycle.api.run_factory import create_run, reload_run
from shipcycle.api.serialize import redact_citations, run_out, ts
from shipcycle.domain.requirement import advance
from shipcycle.engine import states as S
from shipcycle.engine.ci import repair_count
from shipcycle.engine.events import set_state
from shipcycle.engine.runner import RUNNER_NAMES
from shipcycle.engine.states import IllegalTransition
from shipcycle.store.db import get_session, new_session
from shipcycle.store.tables_core import Project, ProjectMember, Requirement, User
from shipcycle.store.tables_runs import Event, ModelCall, Run, RunCycle, ToolCall
from shipcycle.store.tables_specs import WorkflowStep, WorkflowStepAttempt
from shipcycle.worker.dispatch import dispatch_run

router = APIRouter(tags=["runs"])


class CodeRunCreate(BaseModel):
    project_key: str
    task: str = Field(min_length=1, max_length=4000)
    requirement: str | None = None  # id or number, e.g. PAY-12
    runner: Literal["harness", "cli-dsh", "cli-codex"] | None = None


class Reason(BaseModel):
    reason: str = Field(default="人工操作", max_length=500)


def _load(s: Session, user: User, run_id: str, min_role: str = "viewer") -> Run:
    r = s.get(Run, run_id) or s.scalar(select(Run).where(Run.number == run_id.upper()))
    if r is None:
        raise api_error(404, "RUN_NOT_FOUND", f"运行不存在：{run_id}")
    ensure_member(s, user, s.get(Project, r.project_id), min_role)
    return r


@router.get("/runs")
def list_runs(project: str | None = None, state: str | None = None, user: User = Depends(current_user),
              s: Session = Depends(get_session)):
    q = (select(Run).join(ProjectMember, ProjectMember.project_id == Run.project_id)
         .where(ProjectMember.user_id == user.id))
    if project:
        q = q.join(Project, Project.id == Run.project_id).where(Project.key == project.upper())
    if state:
        q = q.where(Run.state == state)
    return [run_out(s, r) for r in s.scalars(q.order_by(Run.created_at.desc()).limit(200)).all()]


@router.post("/runs", status_code=202)
def start_code_run(body: CodeRunCreate, user: User = Depends(current_user), s: Session = Depends(get_session)):
    p = require_member("developer")(body.project_key, user, s)
    req_id = None
    if body.requirement:
        req = s.get(Requirement, body.requirement) or s.scalar(
            select(Requirement).where(Requirement.number == body.requirement.upper()))
        if req is None or req.project_id != p.id:
            raise api_error(404, "REQUIREMENT_NOT_FOUND", f"需求不存在：{body.requirement}")
        req_id = req.id
    run = create_run(s, p, user, "code", body.task.splitlines()[0][:120], {"task": body.task}, req_id,
                     runner=body.runner)
    mode = dispatch_run(run.id)
    return {"mode": mode, "run": run_out(s, reload_run(s, run.id), detail=True)}


@router.get("/runs/{run_id}")
def get_run(run_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    return run_out(s, _load(s, user, run_id), detail=True)


@router.get("/runs/{run_id}/cycles")
def get_cycles(run_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    r = _load(s, user, run_id)
    rows = s.scalars(select(RunCycle).where(RunCycle.run_id == r.id).order_by(RunCycle.seq)).all()
    return [{"seq": c.seq, "input": c.input, "diff": c.diff, "harness_stop": c.harness_stop, "rounds": c.rounds,
             "verify_result": c.verify_result, "decision": c.decision, "reason": c.reason,
             "created_at": ts(c.created_at)} for c in rows]


@router.get("/runs/{run_id}/steps")
def get_steps(run_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    """Workflow steps with every attempt; non-workflow runs simply have no step rows."""
    r = _load(s, user, run_id)
    role = role_of(s, r.project_id, user.id) or "viewer"
    steps = s.scalars(select(WorkflowStep).where(WorkflowStep.run_id == r.id).order_by(WorkflowStep.seq)).all()
    out = []
    for st in steps:
        atts = s.scalars(select(WorkflowStepAttempt).where(WorkflowStepAttempt.step_id == st.id)
                         .order_by(WorkflowStepAttempt.attempt)).all()
        out.append({"step_key": st.step_key, "seq": st.seq, "status": st.status,
                    "attempt_count": st.attempt_count,
                    "attempts": [{"attempt": a.attempt, "status": a.status, "feedback": a.feedback,
                                  "query": a.query, "evidence": redact_citations(a.evidence or [], role),
                                  "output": a.output, "raw_output": a.raw_output, "gate": a.gate,
                                  "prompt_tokens": a.prompt_tokens, "completion_tokens": a.completion_tokens,
                                  "created_at": ts(a.created_at)} for a in atts]})
    return out


@router.get("/runs/{run_id}/model-calls")
def get_model_calls(run_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    r = _load(s, user, run_id)
    rows = s.scalars(select(ModelCall).where(ModelCall.run_id == r.id).order_by(ModelCall.id)).all()
    return [{"cycle": m.cycle_seq, "round": m.round, "provider": m.provider, "model": m.model,
             "prompt_tokens": m.prompt_tokens, "completion_tokens": m.completion_tokens,
             "latency_ms": m.latency_ms, "status": m.status, "error": m.error} for m in rows]


@router.get("/runs/{run_id}/tool-calls")
def get_tool_calls(run_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    r = _load(s, user, run_id)
    rows = s.scalars(select(ToolCall).where(ToolCall.run_id == r.id).order_by(ToolCall.id)).all()
    return [{"cycle": t.cycle_seq, "round": t.round, "name": t.name, "args": t.args, "allowed": t.allowed,
             "status": t.status, "result_summary": t.result_summary, "duration_ms": t.duration_ms} for t in rows]


@router.get("/runs/{run_id}/events")
async def stream_events(run_id: str, request: Request, last_event_id: str | None = Header(default=None),
                        user: User = Depends(current_user), s: Session = Depends(get_session)):
    """SSE. Resume with Last-Event-ID; the stream ends once the run is terminal and drained."""
    rid = _load(s, user, run_id).id
    cursor = int(last_event_id) if last_event_id and last_event_id.isdigit() else 0

    async def gen():
        nonlocal cursor
        while not await request.is_disconnected():
            with new_session() as rs:
                evs = rs.scalars(select(Event).where(Event.subject_id == rid, Event.id > cursor)
                                 .order_by(Event.id)).all()
                state = rs.get(Run, rid).state
            for e in evs:
                cursor = e.id
                payload = {"type": e.type, "ts": ts(e.ts), "data": e.data}
                yield f"id: {e.id}\nevent: {e.type}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
            if state in S.STOPPED and not evs:
                yield "event: end\ndata: {}\n\n"
                return
            await asyncio.sleep(0.5)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def _transition(s: Session, user: User, run_id: str, dst: str, reason: str) -> Run:
    r = _load(s, user, run_id, "developer")
    try:
        set_state(s, r, dst, reason, actor_id=user.id)
    except IllegalTransition as e:
        raise api_error(409, "ILLEGAL_TRANSITION", str(e)) from e
    return r


@router.post("/runs/{run_id}/cancel")
def cancel_run(run_id: str, body: Reason | None = None, user: User = Depends(current_user),
               s: Session = Depends(get_session)):
    r = _transition(s, user, run_id, S.CANCELLED, f"{user.name} 取消：{(body or Reason()).reason}")
    return run_out(s, r, detail=True)


@router.post("/runs/{run_id}/handoff")
def handoff_run(run_id: str, body: Reason | None = None, user: User = Depends(current_user),
                s: Session = Depends(get_session)):
    r = _transition(s, user, run_id, S.HANDED_OFF, f"{user.name} 转人工：{(body or Reason()).reason}")
    return run_out(s, r, detail=True)


@router.post("/runs/{run_id}/retry", status_code=202)
def retry_run(run_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    """Start a fresh run with the same input as this one (the original stays in history)."""
    r = _load(s, user, run_id, "developer")
    if r.kind not in ("clarify", "workflow", "code"):
        raise api_error(409, "RETRY_UNSUPPORTED", f"{r.kind} 类型的运行不支持重新执行")
    if r.kind == "workflow":
        active = s.scalar(select(Run).where(Run.requirement_id == r.requirement_id, Run.kind == "workflow",
                                             Run.state.in_(S.LIVE | {S.AWAITING_REVIEW})))
        if active is not None:
            raise api_error(409, "WORKFLOW_IN_PROGRESS", "该需求已有进行中的规格工作流")
    p = s.get(Project, r.project_id)
    # Preserve the selected route for code retries. Old rows with a removed
    # runner fall back to the current default, while clarify/workflow retries
    # keep their historical create_run behavior.
    runner = r.runner if r.kind == "code" and r.runner in RUNNER_NAMES else None
    fresh = create_run(s, p, user, r.kind, r.title, dict(r.input or {}),
                      requirement_id=r.requirement_id, runner=runner)
    mode = dispatch_run(fresh.id)
    return {"mode": mode, "run": run_out(s, reload_run(s, fresh.id), detail=True)}


@router.post("/runs/{run_id}/resume", status_code=202)
def resume_run(run_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    r = _transition(s, user, run_id, S.READY, f"{user.name} 接管后恢复执行")
    r.responsible_id = user.id
    s.commit()
    mode = dispatch_run(r.id)
    return {"mode": mode, "run": run_out(s, reload_run(s, r.id), detail=True)}


@router.post("/runs/{run_id}/approve")
def approve_run(run_id: str, body: Reason | None = None, user: User = Depends(current_user),
                s: Session = Depends(get_session)):
    """代码评审通过：运行收口为 succeeded；关联需求若已 active 则进入 done。"""
    r = _load(s, user, run_id, "developer")
    if r.kind != "code" or r.state != S.AWAITING_REVIEW:
        raise api_error(409, "ILLEGAL_TRANSITION", "只有待评审的代码运行可以批准")
    r = _transition(s, user, run_id, S.SUCCEEDED, f"{user.name} 批准：{(body or Reason()).reason}")
    if r.requirement_id:
        req = s.get(Requirement, r.requirement_id)
        if req is not None and req.status == "active":
            try:
                advance(req, "done")
            except ValueError as e:
                raise api_error(409, "ILLEGAL_REQUIREMENT_TRANSITION", str(e)) from e
            s.commit()
    return run_out(s, reload_run(s, r.id), detail=True)


@router.post("/runs/{run_id}/reject", status_code=202)
def reject_run(run_id: str, body: Reason | None = None, user: User = Depends(current_user),
               s: Session = Depends(get_session)):
    """代码评审打回：仍有修复预算则继续修，否则转人工。"""
    r = _load(s, user, run_id, "developer")
    if r.kind != "code" or r.state != S.AWAITING_REVIEW:
        raise api_error(409, "ILLEGAL_TRANSITION", "只有待评审的代码运行可以打回")
    reason = (body or Reason()).reason
    repairs = repair_count(s, r)
    if repairs < r.max_repairs:
        r = _transition(s, user, run_id, S.REPAIRING, f"{user.name} 打回：{reason}")
        mode = dispatch_run(r.id)
        return {"mode": mode, "run": run_out(s, reload_run(s, r.id), detail=True)}
    r = _transition(s, user, run_id, S.HANDED_OFF, f"{user.name} 打回且修复次数已用尽：{reason}")
    return {"mode": "inline", "run": run_out(s, r, detail=True)}
