"""Unit tests for GitProvider protocol and its implementations."""
import base64
import json

import httpx
import pytest

from shipcycle.config import Settings
from shipcycle.engine.git_provider import FakeGitProvider, GiteaProvider, GitError

settings = Settings()


def test_fake_commit_is_deterministic_and_message_sensitive():
    g = FakeGitProvider()
    a = g.commit("ai/run-PAY-R-1", {"orders/refund.py": "x"}, "m1")
    assert a.sha.startswith("fake-") and a.sha == g.commit("ai/run-PAY-R-1", {"orders/refund.py": "x"}, "m1").sha
    assert a.sha != g.commit("ai/run-PAY-R-1", {"orders/refund.py": "x"}, "m2").sha


def test_gitea_commit_creates_branch_and_updates_file():
    seen = []

    def handler(req: httpx.Request):
        seen.append((req.method, req.url.path, json.loads(req.content) if req.content else None))
        if req.url.path.endswith("/branches/ai/run-PAY-R-1"):
            return httpx.Response(404)
        if "/contents/orders/refund.py" in req.url.path:
            return httpx.Response(200, json={"sha": "blob1"})
        if req.url.path.endswith("/contents"):
            return httpx.Response(201, json={"commit": {"sha": "abc123"}})
        return httpx.Response(500, text="unexpected request")

    ref = GiteaProvider(settings, httpx.MockTransport(handler)).commit("ai/run-PAY-R-1", {"orders/refund.py": "x"}, "m")
    body = seen[-1][2]
    assert ref.sha == "abc123" and body["new_branch"] == "ai/run-PAY-R-1" and body["branch"] == "main"
    assert body["files"][0] == {"operation": "update", "path": "orders/refund.py",
                                "content": base64.b64encode(b"x").decode(), "sha": "blob1"}


def test_gitea_error_raises_git_error():
    with pytest.raises(GitError, match="503"):
        GiteaProvider(settings, httpx.MockTransport(lambda r: httpx.Response(503))).open_pr("b", "t", "x")


def test_gitea_delete_entry_carries_blob_sha():
    seen = []

    def handler(req: httpx.Request):
        seen.append((req.method, req.url.path, json.loads(req.content) if req.content else None))
        if "/contents/orders/legacy.py" in req.url.path and req.method == "GET":
            return httpx.Response(200, json={"sha": "blob-del"})
        if req.url.path.endswith("/contents"):
            return httpx.Response(201, json={"commit": {"sha": "del456"}})
        return httpx.Response(500, text="unexpected request")

    ref = GiteaProvider(settings, httpx.MockTransport(handler)).commit(
        "ai/run-PAY-R-2", {"orders/legacy.py": None}, "remove legacy")
    body = seen[-1][2]
    entry = body["files"][0]
    assert ref.sha == "del456"
    assert entry["operation"] == "delete" and entry["path"] == "orders/legacy.py"
    assert entry["sha"] == "blob-del"


def test_gitea_delete_of_missing_blob_raises_git_error():
    def handler(req: httpx.Request):
        if req.url.path.endswith("/branches/ai/run-PAY-R-3"):
            return httpx.Response(404)
        if "/contents/orders/ghost.py" in req.url.path and req.method == "GET":
            return httpx.Response(404)
        return httpx.Response(500, text="unexpected request")

    with pytest.raises(GitError, match="delete"):
        GiteaProvider(settings, httpx.MockTransport(handler)).commit(
            "ai/run-PAY-R-3", {"orders/ghost.py": None}, "remove ghost")
