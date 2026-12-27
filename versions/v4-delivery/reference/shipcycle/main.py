"""FastAPI app: routers under /api/v1, uniform error body {"error": {code, message}}."""
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from shipcycle.api.routers import (
    board,
    changes,
    code_tasks,
    hooks,
    knowledge,
    projects,
    requirements,
    runs,
    sessions,
    specs,
)
from shipcycle.config import get_settings

PREFIX = "/api/v1"

ROADMAP = [
    {"version": "v1.0", "title": "框架搭建",
     "modules": ["项目 / 需求 / 运行", "最小 Harness", "交付循环状态机", "研发助理"]},
    {"version": "v2.0", "title": "知识库与规格工作流", "modules": ["知识检索与引用", "规格包", "顺序工作流"]},
    {"version": "v3.0", "title": "需求看板", "modules": ["四栏看板", "交付状态机", "人工接管"]},
    {"version": "v4.0", "title": "代码交付循环", "modules": ["统一 Runner", "Git 与 PR", "CI 门禁", "变更记录"]},
]

app = FastAPI(title="ShipCycle", version="4.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(StarletteHTTPException)
async def http_error(_req: Request, exc: StarletteHTTPException):
    detail = exc.detail if isinstance(exc.detail, dict) else {"code": "HTTP_ERROR", "message": str(exc.detail)}
    return JSONResponse(status_code=exc.status_code, content={"error": detail})


@app.exception_handler(RequestValidationError)
async def request_validation_error(_req: Request, exc: RequestValidationError):
    errs = exc.errors()
    first = errs[0] if errs else {}
    loc = ".".join(str(x) for x in first.get("loc", []) if x != "body")
    msg = first.get("msg", "请求参数不合法")
    return JSONResponse(status_code=422, content={"error": {
        "code": "VALIDATION_ERROR", "message": f"{loc}：{msg}" if loc else msg}})


for module in (projects, requirements, runs, sessions, knowledge, specs, board, code_tasks, changes, hooks):
    app.include_router(module.router, prefix=PREFIX)


@app.get(f"{PREFIX}/health")
def health():
    st = get_settings()
    return {"status": "ok", "provider": st.provider, "run_mode": st.run_mode}


@app.get(f"{PREFIX}/meta/roadmap")
def roadmap():
    return {"current_version": "v4.0", "versions": ROADMAP}
