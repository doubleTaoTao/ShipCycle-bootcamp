"""Code tasks: create a code run from a confirmed spec, with a derived change boundary."""
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.api.deps import api_error, current_user, require_member
from shipcycle.api.run_factory import create_run, reload_run
from shipcycle.api.serialize import run_out
from shipcycle.config import get_settings
from shipcycle.domain.scope import analyze_scope, build_code_task
from shipcycle.engine import states as S
from shipcycle.engine.events import set_state
from shipcycle.store.db import get_session
from shipcycle.store.tables_core import Project, Requirement, User
from shipcycle.store.tables_runs import Run
from shipcycle.store.tables_specs import SpecPackage
from shipcycle.worker.dispatch import dispatch_run

router = APIRouter(tags=["code-tasks"])


class CodeTaskCreate(BaseModel):
    runner: Literal["harness", "cli-dsh", "cli-codex"] | None = None


def _repo_files(sample_repo_dir: str) -> list[str]:
    root = Path(sample_repo_dir)
    if not root.is_dir():
        return []
    skip = {"__pycache__", ".pytest_cache", ".ruff_cache", ".git"}
    out = []
    for p in root.rglob("*"):
        if p.is_file() and not (skip & set(p.parts)):
            out.append(str(p.relative_to(root)).replace("\\", "/"))
    return sorted(out)


@router.post("/requirements/{req_id}/code-tasks", status_code=202)
def start_code_task(req_id: str, body: CodeTaskCreate | None = None,
                    user: User = Depends(current_user), s: Session = Depends(get_session)):
    req = s.get(Requirement, req_id) or s.scalar(
        select(Requirement).where(Requirement.number == req_id.upper()))
    if req is None:
        raise api_error(404, "REQUIREMENT_NOT_FOUND", f"需求不存在：{req_id}")
    p = s.get(Project, req.project_id)
    require_member("developer")(p.key, user, s)

    if req.status != "active":
        raise api_error(409, "REQUIREMENT_NOT_ACTIVE",
                        "需求未进入可执行状态（需确认规格包后转 active）")
    spec = s.scalar(select(SpecPackage).where(
        SpecPackage.requirement_id == req.id, SpecPackage.status == "confirmed"))
    if spec is None:
        raise api_error(409, "SPEC_NOT_CONFIRMED", "该需求没有已确认的规格包")

    active = s.scalar(select(Run).where(
        Run.requirement_id == req.id, Run.kind == "code",
        Run.state.in_(S.LIVE | S.WAITING)))
    if active is not None:
        raise api_error(409, "CODE_TASK_IN_PROGRESS", "该需求已有进行中或等待人工的代码任务")

    st = get_settings()
    content = spec.content or {}
    repo_files = _repo_files(st.sample_repo_dir)
    report = analyze_scope(content, repo_files)
    task_text = build_code_task(content, req.title)
    inp = {
        "task": task_text,
        "spec_id": spec.id,
        "spec_version": spec.version,
        "contract": content.get("contract"),
        "scope": {"matched": report.matched, "allowed_paths": report.allowed_paths},
    }
    runner = (body.runner if body is not None else None) or None
    run = create_run(s, p, user, "code", req.title[:120], inp,
                     requirement_id=req.id, runner=runner)

    if report.gaps:
        set_state(s, run, S.HANDED_OFF, "影响面无法确定：" + "；".join(report.gaps))
        return {"mode": "handed_off", "run": run_out(s, reload_run(s, run.id), detail=True)}

    mode = dispatch_run(run.id)
    return {"mode": mode, "run": run_out(s, reload_run(s, run.id), detail=True)}
