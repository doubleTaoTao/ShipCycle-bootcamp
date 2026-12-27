"""Task 8: 外部 CI 门禁 — webhook + inject_ci helper."""
import pytest

from shipcycle.config import get_settings
from shipcycle.engine.ci import inject_ci
from tests.conftest import GOOD_REFUND, active_requirement, code_cycle


@pytest.fixture(autouse=True)
def ci_env(monkeypatch):
    monkeypatch.setenv("CI_PROVIDER", "fake")
    monkeypatch.setenv("CI_HOOK_TOKEN", "t0k3n")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_waits_for_ci_then_review(api, script_provider):
    script_provider(*code_cycle(GOOD_REFUND))
    run = api("daniel").post("/runs", {"project_key": "PAY", "task": "补校验"}).json()["run"]
    assert run["state"] == "verifying" and run["ci_status"] == "pending"
    assert inject_ci(run["id"], "pass") == "review"
    assert api("daniel").get(f"/runs/{run['id']}").json()["state"] == "awaiting_review"


def test_ci_fail_repairs_then_passes_and_approves(api, script_provider):
    req = active_requirement(api, script_provider)
    script_provider(*code_cycle(GOOD_REFUND, 1))
    run = api("daniel").post(f"/requirements/{req['number']}/code-tasks", {}).json()["run"]
    first_sha = run["head_sha"]
    script_provider(*code_cycle(GOOD_REFUND + "\n# fix\n", 2))
    assert inject_ci(run["id"], "fail", ["pytest"]) == "repair"
    body = api("daniel").get(f"/runs/{run['id']}").json()
    assert body["state"] == "verifying" and body["cycle_count"] == 2 and body["head_sha"] != first_sha
    cycles = api("daniel").get(f"/runs/{run['id']}/cycles").json()
    assert "pytest" in cycles[1]["input"]["feedback"]
    inject_ci(run["id"], "pass")
    assert api("daniel").post(f"/runs/{run['id']}/approve", {"reason": "ok"}).json()["state"] == "succeeded"
    assert api("daniel").get(f"/requirements/{req['number']}").json()["status"] == "done"


def test_ci_fail_without_budget_hands_off(api, script_provider, monkeypatch):
    monkeypatch.setenv("MAX_REPAIRS", "0")
    get_settings.cache_clear()
    script_provider(*code_cycle(GOOD_REFUND))
    run = api("daniel").post("/runs", {"project_key": "PAY", "task": "补校验"}).json()["run"]
    assert inject_ci(run["id"], "fail", ["ruff"]) == "handoff"
    assert api("daniel").get(f"/runs/{run['id']}").json()["state"] == "handed_off"


def test_webhook_auth(api, script_provider, client):
    script_provider(*code_cycle(GOOD_REFUND))
    run = api("daniel").post("/runs", {"project_key": "PAY", "task": "补校验"}).json()["run"]
    payload = {"run_id": run["id"], "head_sha": run["head_sha"], "conclusion": "pass"}
    assert client.post("/api/v1/hooks/ci", json=payload).status_code == 401
    assert client.post("/api/v1/hooks/ci", json=payload, headers={"X-Hook-Token": "bad"}).status_code == 401
    ok = client.post("/api/v1/hooks/ci", json=payload, headers={"X-Hook-Token": "t0k3n"})
    assert ok.status_code == 200 and ok.json()["result"] == "review"


def test_webhook_disabled_when_token_unset(api, script_provider, client, monkeypatch):
    monkeypatch.setenv("CI_HOOK_TOKEN", "")
    get_settings.cache_clear()
    r = client.post("/api/v1/hooks/ci",
                    json={"run_id": "x", "head_sha": "y", "conclusion": "pass"},
                    headers={"X-Hook-Token": ""})
    assert r.status_code == 401


def test_duplicate_stale_and_late_callbacks(api, script_provider, client):
    h = {"X-Hook-Token": "t0k3n"}
    script_provider(*code_cycle(GOOD_REFUND))
    run = api("daniel").post("/runs", {"project_key": "PAY", "task": "补校验"}).json()["run"]
    p = {"run_id": run["id"], "head_sha": run["head_sha"], "conclusion": "pass"}
    assert client.post("/api/v1/hooks/ci", json=p, headers=h).json()["result"] == "review"
    assert client.post("/api/v1/hooks/ci", json=p, headers=h).json()["result"] == "noop"
    stale = client.post("/api/v1/hooks/ci", json={**p, "head_sha": "old"}, headers=h)
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "CI_STALE"
    late = client.post("/api/v1/hooks/ci", json={**p, "conclusion": "fail"}, headers=h)
    assert late.status_code == 409 and late.json()["error"]["code"] == "CI_NOT_WAITING"
    assert api("daniel").get(f"/runs/{run['id']}").json()["state"] == "awaiting_review"


def test_callback_after_cancel_is_rejected(api, script_provider, client):
    script_provider(*code_cycle(GOOD_REFUND))
    run = api("daniel").post("/runs", {"project_key": "PAY", "task": "补校验"}).json()["run"]
    api("daniel").post(f"/runs/{run['id']}/cancel", {"reason": "不要了"})
    r = client.post("/api/v1/hooks/ci",
                    json={"run_id": run["id"], "head_sha": run["head_sha"], "conclusion": "pass"},
                    headers={"X-Hook-Token": "t0k3n"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "CI_NOT_WAITING"


def test_ci_repairs_consume_budget(api, script_provider, monkeypatch):
    monkeypatch.setenv("MAX_REPAIRS", "1")
    get_settings.cache_clear()
    script_provider(*code_cycle(GOOD_REFUND, 1))
    run = api("daniel").post("/runs", {"project_key": "PAY", "task": "补校验"}).json()["run"]
    script_provider(*code_cycle(GOOD_REFUND + "\n# fix\n", 2))
    assert inject_ci(run["id"], "fail", ["pytest"]) == "repair"
    assert inject_ci(run["id"], "fail", ["pytest"]) == "handoff"
