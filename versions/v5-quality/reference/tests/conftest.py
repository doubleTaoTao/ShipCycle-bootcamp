"""Offline test harness: fresh SQLite per test, inline execution, FakeProvider, seeded 北辰云商 data."""
import json
import os
from pathlib import Path

import pytest

SAMPLE_REPO = Path(__file__).resolve().parents[4] / "shared" / "sample-repo"
KNOWLEDGE_DIR = Path(__file__).resolve().parents[4] / "shared" / "knowledge"
os.environ.update(PROVIDER="fake", RUN_MODE="inline", SAMPLE_REPO_DIR=str(SAMPLE_REPO), MAX_REPAIRS="2",
                  EMBEDDING_PROVIDER="fake", KNOWLEDGE_DIR=str(KNOWLEDGE_DIR),
                  KNOWLEDGE_MIN_SCORE="0.20", GIT_PROVIDER="fake", CI_PROVIDER="local")

from fastapi.testclient import TestClient  # noqa: E402

from shipcycle.config import get_settings  # noqa: E402
from shipcycle.runners.providers import set_provider_override  # noqa: E402
from shipcycle.runners.providers.base import ModelResponse, ToolCallReq  # noqa: E402
from shipcycle.runners.providers.fake import FakeProvider  # noqa: E402
from shipcycle.seed import seed  # noqa: E402
from shipcycle.store import Base  # noqa: E402
from shipcycle.store.db import engine, reset_engine  # noqa: E402


def _configure(db_file: Path, ws_dir: Path) -> None:
    os.environ["DATABASE_URL"] = f"sqlite:///{db_file.as_posix()}"
    os.environ["WORKSPACES_DIR"] = str(ws_dir)
    get_settings.cache_clear()
    reset_engine()


@pytest.fixture
def db(tmp_path):
    """A fresh, seeded database. Yields reconnect(), which reopens it like a page refresh or a new process."""
    db_file, ws_dir = tmp_path / "work.db", tmp_path / "ws"
    _configure(db_file, ws_dir)
    Base.metadata.create_all(engine())
    seed(include_knowledge=False)
    yield lambda: _configure(db_file, ws_dir)
    set_provider_override(None)
    reset_engine()


class As:
    """HTTP client bound to one dev identity."""

    def __init__(self, client: TestClient, login: str | None):
        self.c = client
        self.h = {"X-Dev-User": login} if login else {}

    def get(self, url, **kw):
        return self.c.get("/api/v1" + url, headers=self.h, **kw)

    def post(self, url, json=None, **kw):
        return self.c.post("/api/v1" + url, json=json, headers=self.h, **kw)

    def put(self, url, json=None, **kw):
        return self.c.put("/api/v1" + url, json=json, headers=self.h, **kw)

    def patch(self, url, json=None, **kw):
        return self.c.patch("/api/v1" + url, json=json, headers=self.h, **kw)

    def delete(self, url, **kw):
        return self.c.delete("/api/v1" + url, headers=self.h, **kw)


@pytest.fixture
def api(db):
    from shipcycle.main import app
    client = TestClient(app)
    return lambda login="daniel": As(client, login)


@pytest.fixture
def client(db):
    from shipcycle.main import app
    return TestClient(app)


def code_cycle(content: str, i: int = 1) -> list[ModelResponse]:
    """One harness round that writes orders/refund.py, then a final answer with unknown usage."""
    call = ToolCallReq(f"w{i}", "write_file", json.dumps({"path": "orders/refund.py", "content": content}))
    return [ModelResponse(None, [call], prompt_tokens=200, completion_tokens=50),
            ModelResponse("已完成修改", prompt_tokens=None, completion_tokens=None)]


ORIGINAL_REFUND = (SAMPLE_REPO / "orders" / "refund.py").read_text(encoding="utf-8")
GOOD_REFUND = ORIGINAL_REFUND.replace(
    "    order.refunded += amount",
    "    if amount > order.paid - order.refunded:\n"
    "        raise RefundError('REFUND_AMOUNT_EXCEEDED', status=422)\n"
    "    order.refunded += amount")
BAD_REFUND = GOOD_REFUND.replace("order.refunded += amount", "order.refunded -= amount")


@pytest.fixture
def script_provider():
    def use(*responses: ModelResponse) -> FakeProvider:
        p = FakeProvider(list(responses))
        set_provider_override(p)
        return p
    return use


# ── shared workflow helper (used by test_review and test_code_tasks) ──────────

_ANALYZE = {
    "user_story": "作为客服专员，我希望发起退款时校验金额不超过可退余额，以便避免超额退款造成资损。",
    "acceptance_criteria": [
        "【正常】未超额：假如可退余额为 100 元，当客服发起 60 元退款，那么返回 200 且可退余额变为 40 元",
        "【边界】恰好退完：假如可退余额为 40 元，当发起 40 元退款，那么返回 200 且可退余额变为 0",
        "【异常】超额退款：假如可退余额为 40 元，当发起 41 元退款，那么返回 422，错误码 REFUND_AMOUNT_EXCEEDED",
    ],
    "open_questions": [],
    "citations": [1],
}

_DESIGN_BASE = {
    "contract": {
        "method": "POST", "path": "/api/v1/refunds", "summary": "发起退款",
        "request": {"path_params": [], "query_params": [],
                    "body": [{"name": "order_id", "type": "string", "required": True,
                               "description": "订单号"}]},
        "response": {"status": 201,
                     "body": [{"name": "refund_id", "type": "string", "required": True,
                                "description": "退款单号"}]},
        "errors": [{"code": "REFUND_AMOUNT_EXCEEDED", "http_status": 422, "when": "超过可退余额"}],
    },
    "tasks": ["[后端] 校验函数（domain；预估 2h）", "[后端] 接入接口（router；预估 2h）",
              "[测试] 三类用例（pytest；预估 2h）"],
    "citations": [1],
}
_REVIEW = {"verdict": "approve", "summary": "符合规范", "issues": [], "citations": [1]}


def _wf_resp(payload):
    import json as _json

    from shipcycle.runners.providers.base import ModelResponse as MR
    return MR(_json.dumps(payload, ensure_ascii=False), prompt_tokens=10, completion_tokens=5, latency_ms=1)


def active_requirement(api, script_provider, *, design_path: str | None = None):
    """Create a PAY requirement and walk it through clarify → spec → confirm → active."""
    import copy

    from shipcycle.seed import seed_knowledge
    seed_knowledge()
    design = copy.deepcopy(_DESIGN_BASE)
    if design_path:
        design["contract"]["path"] = design_path
    daniel, oliver = api("daniel"), api("oliver")
    req = daniel.post("/projects/PAY/requirements",
                      {"title": "退款金额上限", "raw_text": "退款不能超过原订单金额"}).json()
    daniel.post(f"/requirements/{req['number']}/clarify")
    daniel.post(f"/requirements/{req['number']}/accept-clarification")
    script_provider(_wf_resp(_ANALYZE), _wf_resp(design), _wf_resp(_REVIEW))
    daniel.post(f"/requirements/{req['number']}/spec-workflow")
    spec = daniel.get(f"/requirements/{req['number']}/specs").json()[0]
    oliver.post(f"/specs/{spec['id']}/confirm")
    return req
