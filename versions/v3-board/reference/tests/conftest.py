"""Offline test harness: fresh SQLite per test, inline execution, FakeProvider, seeded 北辰云商 data."""
import json
import os
from pathlib import Path

import pytest

SAMPLE_REPO = Path(__file__).resolve().parents[4] / "shared" / "sample-repo"
KNOWLEDGE_DIR = Path(__file__).resolve().parents[4] / "shared" / "knowledge"
os.environ.update(PROVIDER="fake", RUN_MODE="inline", SAMPLE_REPO_DIR=str(SAMPLE_REPO), MAX_REPAIRS="2",
                  EMBEDDING_PROVIDER="fake", KNOWLEDGE_DIR=str(KNOWLEDGE_DIR))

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
