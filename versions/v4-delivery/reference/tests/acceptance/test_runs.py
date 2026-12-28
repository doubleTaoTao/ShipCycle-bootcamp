"""验收 2：启动一次 AI 任务，能查询运行编号、执行人、结果和验证状态。"""
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from shipcycle.config import get_settings
from shipcycle.runners.providers.base import ModelResponse
from tests.conftest import BAD_REFUND, GOOD_REFUND, code_cycle

FAKE_CLI = Path(__file__).resolve().parents[1] / "fixtures" / "fake_cli.py"


def _new_req(zhou):
    body = {"title": "退款金额上限", "raw_text": "退款不能超过原订单金额"}
    return zhou.post("/projects/PAY/requirements", body).json()


def test_clarify_run_is_traceable_and_acceptable(api):
    zhou = api("daniel")
    req = _new_req(zhou)
    r = zhou.post(f"/requirements/{req['number']}/clarify")
    assert r.status_code == 202, r.text
    run = r.json()["run"]
    assert run["number"] == "PAY-R-1"
    assert run["kind"] == "clarify" and run["state"] == "awaiting_review"
    assert run["initiator"]["login"] == "daniel" and run["responsible"]["login"] == "daniel"
    assert run["verification"]["passed"] is True
    assert run["output"]["user_story"] and run["output"]["acceptance_criteria"]
    assert len(run["trace_id"]) == 32

    fetched = zhou.get(f"/runs/{run['number']}").json()
    assert fetched["id"] == run["id"] and fetched["requirement"]["number"] == req["number"]

    acc = zhou.post(f"/requirements/{req['number']}/accept-clarification", {"tasks": [0]})
    assert acc.status_code == 200, acc.text
    body = acc.json()
    assert body["status"] == "clarified" and len(body["tasks"]) == 1 and body["user_story"]
    assert zhou.get(f"/runs/{run['number']}").json()["state"] == "succeeded"


def test_clarify_bad_output_fails_structure_gate(api, script_provider):
    zhou = api("daniel")
    req = _new_req(zhou)
    script_provider(ModelResponse("not json"), ModelResponse("still not json"))
    run = zhou.post(f"/requirements/{req['number']}/clarify").json()["run"]
    assert run["state"] == "failed"
    assert run["verification"]["passed"] is False
    assert "Schema" in run["stop_reason"]
    assert run["prompt_tokens"] is None  # unknown usage stays null, never 0
    r = zhou.post(f"/requirements/{req['number']}/accept-clarification")
    assert r.status_code == 409


def test_code_run_passes_gates_and_awaits_review(api, script_provider):
    zhou = api("daniel")
    script_provider(*code_cycle(GOOD_REFUND))
    run = zhou.post("/runs", {"project_key": "PAY", "task": "给退款补金额上限校验"}).json()["run"]
    assert run["state"] == "awaiting_review", run["stop_reason"]
    assert run["cycle_count"] == 1
    assert (run["prompt_tokens"], run["completion_tokens"]) == (200, 50)

    cycles = zhou.get(f"/runs/{run['id']}/cycles").json()
    assert [g["status"] for g in cycles[0]["verify_result"]["gates"]] == ["pass", "pass", "pass", "pass"]
    assert cycles[0]["decision"] == "review" and "REFUND_AMOUNT_EXCEEDED" in cycles[0]["diff"]

    calls = zhou.get(f"/runs/{run['id']}/model-calls").json()
    assert len(calls) == 2 and calls[1]["prompt_tokens"] is None
    tools = zhou.get(f"/runs/{run['id']}/tool-calls").json()
    assert [(t["name"], t["status"]) for t in tools] == [("write_file", "ok")]


def test_code_run_hands_off_after_repair_limit(api, script_provider):
    zhou = api("daniel")
    script_provider(*code_cycle(BAD_REFUND, 1), *code_cycle(BAD_REFUND, 2), *code_cycle(BAD_REFUND, 3))
    run = zhou.post("/runs", {"project_key": "PAY", "task": "给退款补金额上限校验"}).json()["run"]
    assert run["state"] == "handed_off"
    assert run["cycle_count"] == 3 and "上限" in run["stop_reason"]
    decisions = [c["decision"] for c in zhou.get(f"/runs/{run['id']}/cycles").json()]
    assert decisions == ["repair", "repair", "handoff"]


def test_code_run_records_runner(api, script_provider):
    zhou = api("daniel")
    script_provider(*code_cycle(GOOD_REFUND))
    run = zhou.post("/runs", {"project_key": "PAY", "task": "补校验", "runner": "harness"}).json()["run"]
    assert run["runner"] == "harness" and run["state"] == "awaiting_review"
    assert zhou.post("/runs", {"project_key": "PAY", "task": "x", "runner": "shell"}).status_code == 422


def test_code_run_with_cli_dsh(api, monkeypatch):
    fake_bin = f'"{sys.executable}" "{FAKE_CLI.as_posix()}" dsh good'
    monkeypatch.setenv("CLI_DSH_BIN", fake_bin)
    get_settings.cache_clear()
    zhou = api("daniel")
    run = zhou.post("/runs", {"project_key": "PAY", "task": "补校验", "runner": "cli-dsh"}).json()["run"]
    assert run["runner"] == "cli-dsh" and run["state"] == "awaiting_review", run["stop_reason"]


def test_retry_keeps_cli_runner_after_fixing_its_configuration(api, monkeypatch):
    monkeypatch.setenv("RUNNER_DEFAULT", "harness")
    monkeypatch.setenv("CLI_DSH_BIN", "no-such-dsh-binary")
    get_settings.cache_clear()
    user = api("daniel")
    first = user.post("/runs", {"project_key": "PAY", "task": "补校验", "runner": "cli-dsh"}).json()["run"]
    assert first["state"] == "handed_off"

    monkeypatch.setenv("CLI_DSH_BIN", f'"{sys.executable}" "{FAKE_CLI.as_posix()}" dsh good')
    get_settings.cache_clear()
    fresh = user.post(f"/runs/{first['id']}/retry").json()["run"]
    assert fresh["id"] != first["id"] and fresh["runner"] == "cli-dsh"
    assert fresh["state"] == "awaiting_review", fresh["stop_reason"]


def test_retry_legacy_runner_falls_back_to_default(api, monkeypatch):
    from shipcycle.store.db import new_session
    from shipcycle.store.tables_runs import Run

    monkeypatch.setenv("RUNNER_DEFAULT", "cli-dsh")
    monkeypatch.setenv("CLI_DSH_BIN", "no-such-dsh-binary")
    get_settings.cache_clear()
    user = api("daniel")
    first = user.post("/runs", {"project_key": "PAY", "task": "补校验"}).json()["run"]
    with new_session() as s:
        s.get(Run, first["id"]).runner = "legacy-runner"
        s.commit()
    fresh = user.post(f"/runs/{first['id']}/retry").json()["run"]
    assert fresh["runner"] == "cli-dsh" and fresh["state"] == "handed_off"


def test_codex_works_without_platform_deepseek_credentials(api, monkeypatch):
    monkeypatch.setenv("PROVIDER", "deepseek")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "")
    monkeypatch.setenv("CLI_CODEX_BIN", f'"{sys.executable}" "{FAKE_CLI.as_posix()}" codex good')
    monkeypatch.setenv("CLI_CODEX_API_KEY", "test-only")
    get_settings.cache_clear()
    user = api("daniel")
    run = user.post("/runs", {"project_key": "PAY", "task": "补校验", "runner": "cli-codex"}).json()["run"]
    assert run["state"] == "awaiting_review", run["stop_reason"]
    assert run["prompt_tokens"] == 120 and "REFUND_AMOUNT_EXCEEDED" in run["output"]["diff"]


@pytest.mark.parametrize(("runner", "stop", "diagnostic"), [
    ("cli-dsh", "cli_error", "no-such-dsh-binary"),
    ("cli-codex", "timeout", "超时"),
])
def test_cli_process_failure_hands_off_once_with_diagnostic(api, monkeypatch, runner, stop, diagnostic):
    monkeypatch.setenv("CLI_DSH_BIN", "no-such-dsh-binary")
    monkeypatch.setenv("CLI_CODEX_BIN", f'"{sys.executable}" "{FAKE_CLI.as_posix()}" codex sleep')
    monkeypatch.setenv("CLI_CODEX_API_KEY", "test-only")
    monkeypatch.setenv("CLI_TIMEOUT_S", "1")
    get_settings.cache_clear()
    zhou = api("daniel")
    run = zhou.post("/runs", {"project_key": "PAY", "task": "补校验", "runner": runner}).json()["run"]
    assert run["state"] == "handed_off"
    assert run["cycle_count"] == 1
    assert runner in run["stop_reason"] and diagnostic in run["stop_reason"]
    [cycle] = zhou.get(f"/runs/{run['id']}/cycles").json()
    assert cycle["harness_stop"] == stop and cycle["decision"] == "handoff"
    assert cycle["reason"] == run["stop_reason"]
    assert cycle["verify_result"] == run["verification"]
    [gate] = cycle["verify_result"]["gates"]
    assert gate["name"] == "structure" and gate["status"] == "fail"
    assert diagnostic in gate["detail"]


def test_cancel_releases_the_cli_worker_and_preserves_the_operator_decision(api, monkeypatch):
    monkeypatch.setenv("CLI_DSH_BIN", f'"{sys.executable}" "{FAKE_CLI.as_posix()}" dsh sleep')
    monkeypatch.setenv("CLI_TIMEOUT_S", "30")
    monkeypatch.setenv("CLI_STALL_S", "30")
    get_settings.cache_clear()
    user = api("daniel")
    with ThreadPoolExecutor(max_workers=1) as worker:
        pending = worker.submit(user.post, "/runs", {"project_key": "PAY", "task": "补校验", "runner": "cli-dsh"})
        deadline = time.monotonic() + 5
        while not list(Path(get_settings().workspaces_dir).glob("*/repo/started.txt")):
            assert time.monotonic() < deadline and not pending.done()
            time.sleep(0.05)
        stopped = user.post("/runs/PAY-R-1/cancel", {"reason": "停止执行"}).json()
        result = pending.result(timeout=6).json()["run"]
    assert result["state"] == stopped["state"] == "cancelled"
    assert result["stop_reason"] == stopped["stop_reason"] and "停止执行" in result["stop_reason"]
    assert result["cycle_count"] == 1 and not result["pr_url"]


def test_state_changes_stream_with_reasons(api, script_provider):
    zhou = api("daniel")
    script_provider(*code_cycle(BAD_REFUND, 1), *code_cycle(GOOD_REFUND, 2))
    run = zhou.post("/runs", {"project_key": "PAY", "task": "给退款补金额上限校验"}).json()["run"]
    assert run["state"] == "awaiting_review"
    body = zhou.get(f"/runs/{run['id']}/events").text
    assert body.count("event: run.state_changed") == 7
    assert "feedback" in body and "repairing" in body and "event: end" in body


def test_clarify_rejects_output_that_breaks_spec_format(api, script_provider):
    """Valid JSON is not enough: story, criteria and tasks must follow the spec format."""
    zhou = api("daniel")
    req = _new_req(zhou)
    loose = {"user_story": "支持多次部分退款，累计不超过实付金额",
             "acceptance_criteria": ["可以多次退款", "累计不超过实付", "超额报错"],
             "tasks": ["改退款接口", "加测试", "更新文档"]}
    script_provider(*[ModelResponse(json.dumps(loose, ensure_ascii=False))] * 2)
    run = zhou.post(f"/requirements/{req['number']}/clarify").json()["run"]
    assert run["state"] == "failed"
    errors = run["verification"]["gates"][0]["errors"]
    fields = {e["loc"][0] for e in errors}
    assert fields == {"user_story", "acceptance_criteria", "tasks"}


def test_clarify_retries_once_with_validation_feedback(api, script_provider):
    """A format miss is fed back to the model once; a corrected answer then passes."""
    from shipcycle.runners.providers.fake import DEFAULT_CLARIFICATION
    zhou = api("daniel")
    req = _new_req(zhou)
    bad = dict(DEFAULT_CLARIFICATION, user_story="支持多次部分退款")
    script_provider(ModelResponse(json.dumps(bad, ensure_ascii=False)),
                    ModelResponse(json.dumps(DEFAULT_CLARIFICATION, ensure_ascii=False)))
    run = zhou.post(f"/requirements/{req['number']}/clarify").json()["run"]
    assert run["state"] == "awaiting_review" and run["verification"]["attempts"] == 2
    calls = zhou.get(f"/runs/{run['number']}/model-calls").json()
    assert [c["round"] for c in calls] == [1, 2]
