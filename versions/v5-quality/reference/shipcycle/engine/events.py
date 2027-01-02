"""Event log + guarded state changes. Every state change leaves a run.state_changed event with a reason."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.engine.states import (
    CANCELLED,
    HANDED_OFF,
    READY,
    REPAIRING,
    STOPPED,
    SUCCEEDED,
    TERMINAL,
    WAITING,
    IllegalTransition,
    check_transition,
)
from shipcycle.store.db import utcnow
from shipcycle.store.tables_runs import Event, Run

# 等待人工时允许的出口：收口、打回修复、转人工、续跑。取消另走统一分支。
_WAITING_EXITS = {SUCCEEDED, REPAIRING, HANDED_OFF, READY}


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
    # 真正终态不能再被拖回去；等待态只允许人审、续跑、取消这些明确出口。
    if src in TERMINAL:
        raise IllegalTransition(f"运行已结束（{src}），不能再转为 {dst}")
    if src in WAITING and dst != CANCELLED and dst not in _WAITING_EXITS:
        raise IllegalTransition(f"运行正在等待人工（{src}），不能转为 {dst}")
    check_transition(src, dst)
    run.state = dst
    if src == "ready" and run.started_at is None:
        run.started_at = utcnow()
    if dst in STOPPED:
        run.finished_at = utcnow()
        run.stop_reason = reason
    elif src in WAITING and dst in (READY, REPAIRING):
        # 续跑或打回后再执行：清掉上次停下时写下的结束时间
        run.finished_at = None
        run.stop_reason = reason
    emit(s, "run.state_changed", "run", run.id, project_id=run.project_id, trace_id=run.trace_id,
         actor_id=actor_id, data={"from": src, "to": dst, "reason": reason})
    s.commit()  # commit each step so SSE readers in other processes see progress
