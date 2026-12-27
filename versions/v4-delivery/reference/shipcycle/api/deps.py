"""Request-scoped dependencies: dev identity and project membership.

There is no login page yet: the workbench sends X-Dev-User: <login>. Real auth replaces only
current_user(); require_member / ensure_member and every router stay unchanged.
"""
from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.store.db import get_session
from shipcycle.store.tables_core import ROLES, Project, ProjectMember, User


def api_error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def current_user(x_dev_user: str | None = Header(default=None),
                 s: Session = Depends(get_session)) -> User:
    if not x_dev_user:
        raise api_error(401, "UNAUTHENTICATED", "缺少开发身份：请求头 X-Dev-User")
    user = s.scalar(select(User).where(User.login == x_dev_user))
    if user is None:
        raise api_error(401, "UNKNOWN_USER", f"未知用户：{x_dev_user}")
    return user


def role_of(s: Session, project_id: str, user_id: str) -> str | None:
    return s.scalar(select(ProjectMember.role).where(
        ProjectMember.project_id == project_id, ProjectMember.user_id == user_id))


def ensure_member(s: Session, user: User, project: Project, min_role: str = "viewer") -> str:
    """Raise 403 unless user holds at least min_role in project. Returns the role."""
    role = role_of(s, project.id, user.id)
    if role is None:
        raise api_error(403, "NOT_A_MEMBER", f"你不是 {project.key} 的成员")
    if ROLES.index(role) < ROLES.index(min_role):
        raise api_error(403, "ROLE_TOO_LOW", f"需要 {min_role} 及以上角色，当前为 {role}")
    return role


def require_member(min_role: str = "viewer"):
    """Dependency factory for routes under /projects/{key}/..."""
    def dep(key: str, user: User = Depends(current_user), s: Session = Depends(get_session)) -> Project:
        project = s.scalar(select(Project).where(Project.key == key.upper()))
        if project is None:
            raise api_error(404, "PROJECT_NOT_FOUND", f"项目不存在：{key}")
        ensure_member(s, user, project, min_role)
        return project
    return dep
