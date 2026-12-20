"""Assistant sessions. Each user message produces one chat run; progress streams via /runs/{id}/events."""
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.api.deps import api_error, current_user, ensure_member, require_member
from shipcycle.api.run_factory import create_run, reload_run
from shipcycle.api.serialize import run_out, ts
from shipcycle.ids import new_id
from shipcycle.store.db import get_session
from shipcycle.store.tables_core import Project, User
from shipcycle.store.tables_runs import AssistantSession, Message, Run
from shipcycle.worker.dispatch import dispatch_run

router = APIRouter(tags=["assistant"])


class SessionCreate(BaseModel):
    project_key: str
    title: str = Field(default="新会话", max_length=256)


class MessageCreate(BaseModel):
    content: str = Field(min_length=1, max_length=8000)


def _load(s: Session, user: User, sid: str, min_role: str = "viewer") -> AssistantSession:
    a = s.get(AssistantSession, sid)
    if a is None:
        raise api_error(404, "SESSION_NOT_FOUND", f"会话不存在：{sid}")
    ensure_member(s, user, s.get(Project, a.project_id), min_role)
    if a.user_id != user.id:
        raise api_error(403, "NOT_SESSION_OWNER", "只能查看自己的会话")
    return a


def _status(s: Session, sid: str) -> str:
    last = s.scalar(select(Run).join(Message, Message.run_id == Run.id).where(Message.session_id == sid)
                    .order_by(Run.created_at.desc()).limit(1))
    pending = s.scalar(select(Run).where(Run.kind == "chat", Run.input["session_id"].as_string() == sid,
                                         Run.state.in_(["ready", "executing", "verifying"])).limit(1))
    if pending:
        return "running"
    return "failed" if last and last.state == "failed" else "done"


def _session_out(s: Session, a: AssistantSession) -> dict:
    return {"id": a.id, "project_id": a.project_id, "title": a.title, "status": _status(s, a.id),
            "created_at": ts(a.created_at)}


@router.get("/sessions")
def list_sessions(project: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    p = require_member()(project, user, s)
    rows = s.scalars(select(AssistantSession).where(AssistantSession.project_id == p.id,
                                                    AssistantSession.user_id == user.id)
                     .order_by(AssistantSession.created_at.desc())).all()
    return [_session_out(s, a) for a in rows]


@router.post("/sessions", status_code=201)
def create_session(body: SessionCreate, user: User = Depends(current_user), s: Session = Depends(get_session)):
    p = require_member()(body.project_key, user, s)
    a = AssistantSession(id=new_id("ses"), project_id=p.id, user_id=user.id, title=body.title)
    s.add(a)
    s.flush()
    return _session_out(s, a)


@router.get("/sessions/{sid}")
def get_session_detail(sid: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    a = _load(s, user, sid)
    msgs = s.scalars(select(Message).where(Message.session_id == a.id).order_by(Message.created_at)).all()
    out = _session_out(s, a)
    out["messages"] = []
    for m in msgs:
        item = {"id": m.id, "role": m.role, "content": m.content, "created_at": ts(m.created_at), "run": None}
        if m.run_id:
            item["run"] = run_out(s, s.get(Run, m.run_id))
        out["messages"].append(item)
    return out


@router.post("/sessions/{sid}/messages", status_code=202)
def post_message(sid: str, body: MessageCreate, user: User = Depends(current_user),
                 s: Session = Depends(get_session)):
    a = _load(s, user, sid, "developer")
    if _status(s, a.id) == "running":
        raise api_error(409, "REPLY_IN_PROGRESS", "上一条回复还在进行中，请稍后再发")
    s.add(Message(id=new_id("msg"), session_id=a.id, role="user", content=body.content))
    if a.title == "新会话":
        a.title = body.content.splitlines()[0][:40]
    p = s.get(Project, a.project_id)
    run = create_run(s, p, user, "chat", f"对话：{a.title}", {"session_id": a.id, "message": body.content})
    mode = dispatch_run(run.id)
    return {"mode": mode, "run": run_out(s, reload_run(s, run.id))}
