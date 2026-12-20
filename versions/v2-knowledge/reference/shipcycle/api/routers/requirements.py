"""Requirements: CRUD, AI clarification (creates a clarify run) and human acceptance."""
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.api.deps import api_error, current_user, ensure_member, require_member
from shipcycle.api.run_factory import create_run, reload_run
from shipcycle.api.serialize import requirement_out, run_out
from shipcycle.engine.events import emit
from shipcycle.ids import new_id
from shipcycle.store.db import get_session
from shipcycle.store.tables_core import Project, Requirement, Task, User
from shipcycle.store.tables_runs import Run
from shipcycle.worker.dispatch import dispatch_run

router = APIRouter(tags=["requirements"])
STATUSES = "^(pending|clarified|active|done)$"


class ReqCreate(BaseModel):
    title: str = Field(min_length=1, max_length=256)
    raw_text: str = Field(min_length=1, max_length=4000)
    assignee_login: str | None = None


class ReqPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=256)
    raw_text: str | None = Field(default=None, min_length=1, max_length=4000)
    assignee_login: str | None = None
    status: str | None = Field(default=None, pattern=STATUSES)


class AcceptBody(BaseModel):
    """Indexes of the items to keep; omit to keep everything the AI proposed."""
    acceptance_criteria: list[int] | None = None
    tasks: list[int] | None = None


def _user_id(s: Session, login: str | None) -> str | None:
    if not login:
        return None
    u = s.scalar(select(User).where(User.login == login))
    if u is None:
        raise api_error(404, "USER_NOT_FOUND", f"用户不存在：{login}")
    return u.id


def _load(s: Session, user: User, req_id: str, min_role: str = "viewer") -> tuple[Requirement, Project]:
    r = s.get(Requirement, req_id) or s.scalar(select(Requirement).where(Requirement.number == req_id.upper()))
    if r is None:
        raise api_error(404, "REQUIREMENT_NOT_FOUND", f"需求不存在：{req_id}")
    p = s.get(Project, r.project_id)
    ensure_member(s, user, p, min_role)
    return r, p


@router.get("/projects/{key}/requirements")
def list_requirements(status: str | None = None, p: Project = Depends(require_member()),
                      s: Session = Depends(get_session)):
    q = select(Requirement).where(Requirement.project_id == p.id)
    if status:
        q = q.where(Requirement.status == status)
    return [requirement_out(s, r) for r in s.scalars(q.order_by(Requirement.created_at.desc())).all()]


@router.post("/projects/{key}/requirements", status_code=201)
def create_requirement(body: ReqCreate, p: Project = Depends(require_member("developer")),
                       user: User = Depends(current_user), s: Session = Depends(get_session)):
    p.req_seq += 1
    r = Requirement(id=new_id("req"), project_id=p.id, number=f"{p.key}-{p.req_seq}", title=body.title,
                    raw_text=body.raw_text, assignee_id=_user_id(s, body.assignee_login) or user.id,
                    created_by=user.id)
    s.add(r)
    s.flush()
    emit(s, "requirement.created", "requirement", r.id, project_id=p.id, actor_id=user.id,
         data={"number": r.number})
    return requirement_out(s, r, detail=True)


@router.get("/requirements/{req_id}")
def get_requirement(req_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    r, _ = _load(s, user, req_id)
    return requirement_out(s, r, detail=True)


@router.patch("/requirements/{req_id}")
def patch_requirement(req_id: str, body: ReqPatch, user: User = Depends(current_user),
                      s: Session = Depends(get_session)):
    r, p = _load(s, user, req_id, "developer")
    changes = body.model_dump(exclude_none=True)
    if "assignee_login" in changes:
        r.assignee_id = _user_id(s, changes.pop("assignee_login"))
    for k, v in changes.items():
        setattr(r, k, v)
    emit(s, "requirement.updated", "requirement", r.id, project_id=p.id, actor_id=user.id, data=changes)
    s.flush()
    return requirement_out(s, r, detail=True)


@router.post("/requirements/{req_id}/clarify", status_code=202)
def clarify_requirement(req_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    r, p = _load(s, user, req_id, "developer")
    run = create_run(s, p, user, "clarify", f"澄清：{r.title}", {"title": r.title, "raw_text": r.raw_text},
                     requirement_id=r.id)
    mode = dispatch_run(run.id)
    return {"mode": mode, "run": run_out(s, reload_run(s, run.id), detail=True)}


@router.post("/requirements/{req_id}/accept-clarification")
def accept_clarification(req_id: str, body: AcceptBody | None = None, user: User = Depends(current_user),
                         s: Session = Depends(get_session)):
    r, p = _load(s, user, req_id, "developer")
    run = s.scalar(select(Run).where(Run.requirement_id == r.id, Run.kind == "clarify",
                                     Run.state == "succeeded").order_by(Run.created_at.desc()).limit(1))
    if run is None or not run.output:
        raise api_error(409, "NO_CLARIFICATION", "还没有通过结构校验的澄清结果，请先发起 AI 澄清")
    body = body or AcceptBody()

    def pick(items: list[str], keep: list[int] | None) -> list[str]:
        return items if keep is None else [items[i] for i in keep if 0 <= i < len(items)]

    acs = pick(run.output["acceptance_criteria"], body.acceptance_criteria)
    tasks = pick(run.output["tasks"], body.tasks)
    if not acs:
        raise api_error(422, "EMPTY_ACCEPTANCE", "至少保留一条验收标准")
    r.user_story, r.acceptance_criteria, r.status = run.output["user_story"], acs, "clarified"
    for t in s.scalars(select(Task).where(Task.requirement_id == r.id)).all():
        s.delete(t)
    for i, title in enumerate(tasks, 1):
        s.add(Task(id=new_id("tsk"), requirement_id=r.id, seq=i, title=title))
    emit(s, "requirement.clarification_accepted", "requirement", r.id, project_id=p.id, actor_id=user.id,
         trace_id=run.trace_id, data={"run": run.number, "acceptance_criteria": len(acs), "tasks": len(tasks)})
    s.flush()
    return requirement_out(s, r, detail=True)
