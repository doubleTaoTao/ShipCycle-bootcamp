"""Projects and members. Listing returns only projects the caller belongs to."""
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from shipcycle.api.deps import api_error, current_user, require_member, role_of
from shipcycle.engine.events import emit
from shipcycle.ids import new_id
from shipcycle.store.db import get_session
from shipcycle.store.tables_core import Project, ProjectMember, Requirement, User
from shipcycle.store.tables_knowledge import KnowledgeDocument
from shipcycle.store.tables_runs import Run
from shipcycle.store.tables_specs import SpecPackage

router = APIRouter(tags=["projects"])


class ProjectCreate(BaseModel):
    key: str = Field(pattern=r"^[A-Za-z][A-Za-z0-9]{1,15}$")
    name: str = Field(min_length=1, max_length=128)
    description: str = ""


class MemberAdd(BaseModel):
    login: str
    role: str = Field(pattern="^(viewer|developer|maintainer|owner)$")


def _count(s: Session, col, project_id: str) -> int:
    return s.scalar(select(func.count()).where(col == project_id)) or 0


def _project_out(s: Session, p: Project, user: User) -> dict:
    owner = s.get(User, p.owner_id)
    return {
        "id": p.id, "key": p.key, "name": p.name, "description": p.description,
        "owner": {"login": owner.login, "name": owner.name} if owner else None,
        "members": _count(s, ProjectMember.project_id, p.id),
        "requirements": _count(s, Requirement.project_id, p.id),
        "runs": _count(s, Run.project_id, p.id),
        "documents": _count(s, KnowledgeDocument.project_id, p.id),
        "specs": _count(s, SpecPackage.project_id, p.id),
        "my_role": role_of(s, p.id, user.id),
    }


@router.get("/projects")
def list_projects(user: User = Depends(current_user), s: Session = Depends(get_session)):
    rows = s.scalars(select(Project).join(ProjectMember, ProjectMember.project_id == Project.id)
                     .where(ProjectMember.user_id == user.id).order_by(Project.key)).all()
    return [_project_out(s, p, user) for p in rows]


@router.post("/projects", status_code=201)
def create_project(body: ProjectCreate, user: User = Depends(current_user), s: Session = Depends(get_session)):
    key = body.key.upper()
    if s.scalar(select(Project).where(Project.key == key)):
        raise api_error(409, "PROJECT_EXISTS", f"项目 Key 已存在：{key}")
    p = Project(id=new_id("prj"), org_id=user.org_id, key=key, name=body.name,
                description=body.description, owner_id=user.id)
    s.add(p)
    s.flush()
    s.add(ProjectMember(project_id=p.id, user_id=user.id, role="owner"))
    emit(s, "project.created", "project", p.id, project_id=p.id, actor_id=user.id, data={"key": key})
    s.flush()
    return _project_out(s, p, user)


@router.get("/projects/{key}")
def get_project(p: Project = Depends(require_member()), user: User = Depends(current_user),
                s: Session = Depends(get_session)):
    return _project_out(s, p, user)


@router.get("/projects/{key}/members")
def list_members(p: Project = Depends(require_member()), s: Session = Depends(get_session)):
    rows = s.execute(select(ProjectMember, User).join(User, User.id == ProjectMember.user_id)
                     .where(ProjectMember.project_id == p.id).order_by(User.login)).all()
    return [{"login": u.login, "name": u.name, "role": m.role} for m, u in rows]


@router.post("/projects/{key}/members", status_code=201)
def add_member(body: MemberAdd, p: Project = Depends(require_member("owner")),
               user: User = Depends(current_user), s: Session = Depends(get_session)):
    target = s.scalar(select(User).where(User.login == body.login))
    if target is None:
        raise api_error(404, "USER_NOT_FOUND", f"用户不存在：{body.login}")
    m = s.scalar(select(ProjectMember).where(ProjectMember.project_id == p.id,
                                             ProjectMember.user_id == target.id))
    if m:
        m.role = body.role
    else:
        s.add(ProjectMember(project_id=p.id, user_id=target.id, role=body.role))
    emit(s, "project.member_set", "project", p.id, project_id=p.id, actor_id=user.id,
         data={"login": target.login, "role": body.role})
    return {"login": target.login, "name": target.name, "role": body.role}


@router.delete("/projects/{key}/members/{login}", status_code=204)
def remove_member(login: str, p: Project = Depends(require_member("owner")),
                  user: User = Depends(current_user), s: Session = Depends(get_session)):
    target = s.scalar(select(User).where(User.login == login))
    m = target and s.scalar(select(ProjectMember).where(ProjectMember.project_id == p.id,
                                                        ProjectMember.user_id == target.id))
    if not m:
        raise api_error(404, "MEMBER_NOT_FOUND", f"{login} 不是项目成员")
    owners = s.scalar(select(func.count()).where(ProjectMember.project_id == p.id,
                                                 ProjectMember.role == "owner"))
    if m.role == "owner" and owners <= 1:
        raise api_error(409, "LAST_OWNER", "不能移除最后一个 owner")
    s.delete(m)
    emit(s, "project.member_removed", "project", p.id, project_id=p.id, actor_id=user.id, data={"login": login})
