"""Webhook endpoints for external CI systems."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from shipcycle.api.serialize import run_out
from shipcycle.config import get_settings
from shipcycle.engine.ci import CIConflict, apply_ci_result
from shipcycle.store.db import get_session
from shipcycle.store.tables_runs import Run
from shipcycle.worker.dispatch import dispatch_run

router = APIRouter(tags=["hooks"])


class CIHookBody(BaseModel):
    run_id: str
    head_sha: str
    conclusion: Literal["pass", "fail"]
    failed_steps: list[str] = []


@router.post("/hooks/ci")
def ci_hook(body: CIHookBody, request: Request, s: Session = Depends(get_session)):
    token = request.headers.get("X-Hook-Token", "")
    settings = get_settings()
    if not settings.ci_hook_token or token != settings.ci_hook_token:
        raise HTTPException(status_code=401, detail={"code": "HOOK_UNAUTHORIZED",
                                                      "message": "无效或缺失的 Hook Token"})
    run = s.get(Run, body.run_id)
    if run is None:
        raise HTTPException(status_code=404, detail={"code": "RUN_NOT_FOUND",
                                                      "message": f"运行不存在：{body.run_id}"})
    try:
        result = apply_ci_result(s, run, body.head_sha, body.conclusion,
                                 body.failed_steps, source="webhook")
    except CIConflict as e:
        raise HTTPException(status_code=409, detail={"code": e.code, "message": str(e)}) from e
    if result == "repair":
        dispatch_run(body.run_id)
    return {"result": result, "run": run_out(s, run)}
