"""Event log + guarded state changes. Every state change leaves a run.state_changed event with a reason."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.engine.states import CANCELLED, FAILED, TERMINAL, TRANSITIONS, IllegalTransition, check_transition
from shipcycle.store.db import utcnow
from shipcycle.store.tables_runs import Event, Run


def emit(s: Session, type_: str, subject_kind: str, subject_id: str, *, project_id: str | None = None,
         trace_id: str | None = None, actor_id: str | None = None, data: dict | None = None) -> Event:
    ev = Event(type=type_, subject_kind=subject_kind, subject_id=subject_id, project_id=project_id,
               trace_id=trace_id, actor_id=actor_id, data=data or {})
    s.add(ev)
    s.flush()
    return ev


def set_state(s: Session, run: Run, dst: str, reason: str, actor_id: str | None = None) -> None:
    # run.state can be stale: this session loaded the row before another process (e.g. a human cancel)
    # committed a new state, and commits here never expire it. Read the live value so a cancel wins.
    with s.no_autoflush:
        src = s.scalar(select(Run.state).where(Run.id == run.id))
    # A finished run must not be dragged back by a stale caller (cancelled -> verifying), while the
    # transitions the table still allows (handed_off -> ready for a human resume) keep working.
    if src in TERMINAL and dst not in (CANCELLED, FAILED) and dst not in TRANSITIONS.get(src, set()):
        raise IllegalTransition(f"运行已结束（{src}），不能再转为 {dst}")
    check_transition(src, dst)
    run.state = dst
    if src == "ready" and run.started_at is None:
        run.started_at = utcnow()
    if dst in TERMINAL:
        run.finished_at = utcnow()
        run.stop_reason = reason
    emit(s, "run.state_changed", "run", run.id, project_id=run.project_id, trace_id=run.trace_id,
         actor_id=actor_id, data={"from": src, "to": dst, "reason": reason})
    s.commit()  # commit each step so SSE readers in other processes see progress
