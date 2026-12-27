"""验收 2：启动一次 AI 任务，能查询运行编号、执行人、结果和验证状态。"""
import json

from shipcycle.runners.providers.base import ModelResponse
from tests.conftest import BAD_REFUND, GOOD_REFUND, code_cycle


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
    import sys
    from pathlib import Path
    fixture = Path(__file__).resolve().parents[1] / "fixtures" / "fake_cli.py"
    fake_bin = f"{sys.executable} {fixture.as_posix()} dsh good"
    monkeypatch.setenv("CLI_DSH_BIN", fake_bin)
    from shipcycle.config import get_settings
    get_settings.cache_clear()
    zhou = api("daniel")
    run = zhou.post("/runs", {"project_key": "PAY", "task": "补校验", "runner": "cli-dsh"}).json()["run"]
    assert run["runner"] == "cli-dsh" and run["state"] == "awaiting_review", run["stop_reason"]


def test_code_run_with_unavailable_cli_ends_readably(api, monkeypatch):
    monkeypatch.setenv("CLI_DSH_BIN", "no-such-dsh-binary")
    from shipcycle.config import get_settings
    get_settings.cache_clear()
    zhou = api("daniel")
    run = zhou.post("/runs", {"project_key": "PAY", "task": "补校验", "runner": "cli-dsh"}).json()["run"]
    assert run["state"] == "handed_off"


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
