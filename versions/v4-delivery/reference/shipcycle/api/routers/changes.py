"""Code-change endpoints: latest diff plus full history with rollback hints."""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.api.deps import api_error, current_user
from shipcycle.api.routers.runs import _load
from shipcycle.api.serialize import ts
from shipcycle.store.db import get_session
from shipcycle.store.tables_code import CodeChange
from shipcycle.store.tables_core import User
from shipcycle.store.tables_runs import Run

router = APIRouter(tags=["changes"])


def _row(c: CodeChange, run: Run) -> dict:
    return {"commit_hash": c.commit_hash, "branch": c.branch, "files": c.files_changed,
            "patch": c.patch, "diff_url": c.diff_url, "pr_url": run.pr_url,
            "cycle_seq": c.cycle_seq, "created_at": ts(c.created_at),
            "rollback_command": f"git revert {c.commit_hash}"}


@router.get("/runs/{run_id}/diff")
def get_diff(run_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    r = _load(s, user, run_id)
    c = s.scalar(select(CodeChange).where(CodeChange.run_id == r.id)
                 .order_by(CodeChange.id.desc()).limit(1))
    if c is None:
        raise api_error(404, "CHANGES_NOT_FOUND", f"该运行没有代码变更记录：{run_id}")
    return _row(c, r)


@router.get("/runs/{run_id}/changes")
def list_changes(run_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    r = _load(s, user, run_id)
    rows = s.scalars(select(CodeChange).where(CodeChange.run_id == r.id)
                     .order_by(CodeChange.id.desc())).all()
    return [_row(c, r) for c in rows]
