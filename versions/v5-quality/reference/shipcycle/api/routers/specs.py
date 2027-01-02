"""Spec workflow: start a run for a requirement, list/detail spec packages, confirm and lock."""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.api.deps import api_error, current_user, ensure_member, require_member, role_of
from shipcycle.api.run_factory import create_run, reload_run
from shipcycle.api.serialize import redact_citations, run_out, ts, user_brief
from shipcycle.domain.spec import confirm_spec
from shipcycle.engine import states as S
from shipcycle.store.db import get_session
from shipcycle.store.tables_core import Project, Requirement, User
from shipcycle.store.tables_runs import Run
from shipcycle.store.tables_specs import SpecPackage
from shipcycle.worker.dispatch import dispatch_run

router = APIRouter(tags=["specs"])


def _load_req(s: Session, user: User, req_id: str, min_role: str = "viewer") -> tuple[Requirement, Project, str]:
    r = s.get(Requirement, req_id) or s.scalar(select(Requirement).where(Requirement.number == req_id.upper()))
    if r is None:
        raise api_error(404, "REQUIREMENT_NOT_FOUND", f"需求不存在：{req_id}")
    p = s.get(Project, r.project_id)
    role = ensure_member(s, user, p, min_role)
    return r, p, role


def _load_spec(s: Session, user: User, spec_id: str, min_role: str = "viewer") -> tuple[SpecPackage, Project, str]:
    sp = s.get(SpecPackage, spec_id)
    if sp is None:
        raise api_error(404, "SPEC_NOT_FOUND", f"规格包不存在：{spec_id}")
    p = s.get(Project, sp.project_id)
    role = ensure_member(s, user, p, min_role)
    return sp, p, role


def spec_out(s: Session, sp: SpecPackage, role: str, detail: bool = False) -> dict:
    req = s.get(Requirement, sp.requirement_id)
    run = s.get(Run, sp.workflow_run_id)
    out = {
        "id": sp.id, "project_id": sp.project_id,
        "requirement": {"id": req.id, "number": req.number, "title": req.title} if req else None,
        "version": sp.version, "status": sp.status, "content_hash": sp.content_hash,
        "workflow_run": ({"id": run.id, "number": run.number, "state": run.state, "trace_id": run.trace_id}
                         if run else None),
        "created_by": user_brief(s, sp.created_by), "created_at": ts(sp.created_at),
        "confirmed_by": user_brief(s, sp.confirmed_by), "confirmed_at": ts(sp.confirmed_at),
    }
    if detail:
        out["content"] = sp.content
        out["citations"] = redact_citations(sp.citations or [], role)
    return out


@router.post("/requirements/{req_id}/spec-workflow", status_code=202)
def start_spec_workflow(req_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    req, p, _ = _load_req(s, user, req_id, "developer")
    active = s.scalar(select(Run).where(Run.requirement_id == req.id, Run.kind == "workflow",
                                         Run.state.in_(S.LIVE | {S.AWAITING_REVIEW})))
    if active is not None:
        raise api_error(409, "WORKFLOW_IN_PROGRESS", "该需求已有进行中的规格工作流")
    inp = {"requirement_id": req.id, "number": req.number, "title": req.title, "raw_text": req.raw_text,
           "user_story": req.user_story, "acceptance_criteria": req.acceptance_criteria or []}
    run = create_run(s, p, user, "workflow", f"规格：{req.title}", inp, requirement_id=req.id)
    mode = dispatch_run(run.id)
    return {"mode": mode, "run": run_out(s, reload_run(s, run.id), detail=True)}


@router.get("/requirements/{req_id}/specs")
def list_specs(req_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    req, _, role = _load_req(s, user, req_id)
    rows = s.scalars(select(SpecPackage).where(SpecPackage.requirement_id == req.id)
                     .order_by(SpecPackage.version.desc())).all()
    return [spec_out(s, sp, role) for sp in rows]


@router.get("/projects/{key}/specs")
def project_specs(key: str, status: str | None = None, p: Project = Depends(require_member()),
                  user: User = Depends(current_user), s: Session = Depends(get_session)):
    role = role_of(s, p.id, user.id)
    q = select(SpecPackage).where(SpecPackage.project_id == p.id)
    if status:
        q = q.where(SpecPackage.status == status)
    rows = s.scalars(q.order_by(SpecPackage.created_at.desc())).all()
    return [spec_out(s, sp, role) for sp in rows]


@router.get("/specs/{spec_id}")
def get_spec(spec_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    sp, _, role = _load_spec(s, user, spec_id)
    return spec_out(s, sp, role, detail=True)


@router.post("/specs/{spec_id}/confirm")
def confirm(spec_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    sp, p, role = _load_spec(s, user, spec_id, "maintainer")
    confirm_spec(s, sp, user, p)
    return spec_out(s, sp, role, detail=True)
