"""Read-only project board: GET /projects/{key}/board. Derivation lives in shipcycle.domain.board."""
from collections import defaultdict

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.api.deps import current_user, require_member, role_of
from shipcycle.api.serialize import ts, user_brief
from shipcycle.domain.board import LIVE_STATES, derive, summarize
from shipcycle.engine.delivery import ci_status
from shipcycle.store.db import get_session
from shipcycle.store.tables_core import Project, Requirement, User
from shipcycle.store.tables_runs import Run
from shipcycle.store.tables_specs import SpecPackage, WorkflowStep

router = APIRouter(tags=["board"])


def step_progress(s: Session, run_ids: list[str]) -> dict[str, tuple[int, int]]:
    """For each running workflow run: (current step index, total steps), 1-based."""
    if not run_ids:
        return {}
    rows = s.scalars(select(WorkflowStep).where(WorkflowStep.run_id.in_(run_ids))
                     .order_by(WorkflowStep.run_id, WorkflowStep.seq)).all()
    grouped: dict[str, list[WorkflowStep]] = defaultdict(list)
    for row in rows:
        grouped[row.run_id].append(row)
    out: dict[str, tuple[int, int]] = {}
    for run_id, steps in grouped.items():
        total = len(steps)
        passed = sum(1 for st in steps if st.status == "passed")
        out[run_id] = (min(passed + 1, total), total)
    return out


def board_item(s: Session, req: Requirement, role: str | None, runs: list[Run] | None = None,
               specs: list[SpecPackage] | None = None,
               progress: dict[str, tuple[int, int]] | None = None) -> dict:
    """Serialize one requirement for the board (and for the detail page's `board` field)."""
    if runs is None:
        runs = list(s.scalars(select(Run).where(Run.requirement_id == req.id)).all())
    if specs is None:
        specs = list(s.scalars(select(SpecPackage).where(SpecPackage.requirement_id == req.id)).all())
    if progress is None:
        live = [r.id for r in runs if r.kind == "workflow" and r.state in LIVE_STATES]
        progress = step_progress(s, live)
    running = next((r for r in sorted(runs, key=lambda x: x.created_at, reverse=True)
                    if r.kind == "workflow" and r.state in LIVE_STATES), None)
    step = progress.get(running.id) if running is not None else None
    out = derive(req, runs, specs, role, step_progress=step)
    _ACTIVE_STATES = {"ready", "executing", "verifying", "feedback", "repairing", "awaiting_review", "handed_off"}
    latest_code = next((r for r in sorted(runs, key=lambda x: x.created_at, reverse=True)
                        if r.kind == "code" and r.state in _ACTIVE_STATES), None)
    out["ci_status"] = ci_status(latest_code) if latest_code is not None else None
    out["requirement"] = {"id": req.id, "number": req.number, "title": req.title, "status": req.status,
                          "assignee": user_brief(s, req.assignee_id)}
    out["updated_at"] = ts(out["updated_at"])
    return out


@router.get("/projects/{key}/board")
def project_board(key: str, p: Project = Depends(require_member()), user: User = Depends(current_user),
                  s: Session = Depends(get_session)):
    role = role_of(s, p.id, user.id)
    reqs = s.scalars(select(Requirement).where(Requirement.project_id == p.id)).all()
    runs = s.scalars(select(Run).where(Run.project_id == p.id, Run.requirement_id.is_not(None))).all()
    specs = s.scalars(select(SpecPackage).where(SpecPackage.project_id == p.id)).all()
    runs_by_req: dict[str, list[Run]] = defaultdict(list)
    specs_by_req: dict[str, list[SpecPackage]] = defaultdict(list)
    for r in runs:
        runs_by_req[r.requirement_id].append(r)
    for sp in specs:
        specs_by_req[sp.requirement_id].append(sp)
    live = [r.id for r in runs if r.kind == "workflow" and r.state in LIVE_STATES]
    progress = step_progress(s, live)
    items = [board_item(s, req, role, runs_by_req[req.id], specs_by_req[req.id], progress) for req in reqs]
    items.sort(key=lambda it: it["updated_at"] or "", reverse=True)
    return {"summary": summarize(items), "items": items}
