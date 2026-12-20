"""FastAPI app: routers under /api/v1, uniform error body {"error": {code, message}}."""
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from shipcycle.api.routers import projects, requirements, runs, sessions
from shipcycle.config import get_settings

PREFIX = "/api/v1"

ROADMAP = [
    {"version": "v1.0", "title": "框架搭建",
     "modules": ["项目 / 需求 / 运行", "最小 Harness", "交付循环状态机", "研发助理"]},
]

app = FastAPI(title="ShipCycle", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(StarletteHTTPException)
async def http_error(_req: Request, exc: StarletteHTTPException):
    detail = exc.detail if isinstance(exc.detail, dict) else {"code": "HTTP_ERROR", "message": str(exc.detail)}
    return JSONResponse(status_code=exc.status_code, content={"error": detail})


for module in (projects, requirements, runs, sessions):
    app.include_router(module.router, prefix=PREFIX)


@app.get(f"{PREFIX}/health")
def health():
    st = get_settings()
    return {"status": "ok", "provider": st.provider, "run_mode": st.run_mode}


@app.get(f"{PREFIX}/meta/roadmap")
def roadmap():
    return {"current_version": "v1.0", "versions": ROADMAP}
