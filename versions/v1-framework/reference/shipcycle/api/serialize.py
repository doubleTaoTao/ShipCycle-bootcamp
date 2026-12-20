"""Response shapes shared by routers. Unknown token counts stay null, never 0."""
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.store.tables_core import Requirement, Task, User
from shipcycle.store.tables_runs import Run


def ts(d: datetime | None) -> str | None:
    """Always emit an explicit offset. SQLite drops tzinfo; values are stored in UTC."""
    if d is None:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=UTC)
    return d.isoformat()


def user_brief(s: Session, user_id: str | None) -> dict | None:
    if not user_id:
        return None
    u = s.get(User, user_id)
    return {"id": u.id, "login": u.login, "name": u.name} if u else None


def run_out(s: Session, r: Run, detail: bool = False) -> dict:
    out = {
        "id": r.id, "number": r.number, "project_id": r.project_id, "kind": r.kind, "title": r.title,
        "requirement": None, "runner": r.runner, "state": r.state, "stop_reason": r.stop_reason,
        "cycle_count": r.cycle_count, "max_repairs": r.max_repairs,
        "initiator": user_brief(s, r.initiator_id), "responsible": user_brief(s, r.responsible_id),
        "trace_id": r.trace_id, "prompt_tokens": r.prompt_tokens, "completion_tokens": r.completion_tokens,
        "verification": r.verification,
        "created_at": ts(r.created_at), "started_at": ts(r.started_at), "finished_at": ts(r.finished_at),
    }
    if r.requirement_id:
        req = s.get(Requirement, r.requirement_id)
        out["requirement"] = {"id": req.id, "number": req.number} if req else None
    if detail:
        out["input"], out["output"] = r.input, r.output
    return out


def requirement_out(s: Session, r: Requirement, detail: bool = False) -> dict:
    out = {
        "id": r.id, "number": r.number, "project_id": r.project_id, "title": r.title, "status": r.status,
        "assignee": user_brief(s, r.assignee_id), "created_by": user_brief(s, r.created_by),
        "created_at": ts(r.created_at), "updated_at": ts(r.updated_at),
    }
    if detail:
        tasks = s.scalars(select(Task).where(Task.requirement_id == r.id).order_by(Task.seq)).all()
        runs = s.scalars(select(Run).where(Run.requirement_id == r.id).order_by(Run.created_at.desc())).all()
        out.update({
            "raw_text": r.raw_text, "user_story": r.user_story, "acceptance_criteria": r.acceptance_criteria,
            "tasks": [{"id": t.id, "seq": t.seq, "title": t.title, "status": t.status} for t in tasks],
            "runs": [{"id": x.id, "number": x.number, "kind": x.kind, "state": x.state} for x in runs],
        })
    return out
