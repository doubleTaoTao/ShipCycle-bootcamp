"""验收：代码评审批准 / 打回，以及等待态不再当作终态。"""
import json

from shipcycle.runners.providers.base import ModelResponse
from tests.conftest import GOOD_REFUND, code_cycle

ANALYZE = {
    "user_story": "作为客服专员，我希望发起退款时校验金额不超过可退余额，以便避免超额退款造成资损。",
    "acceptance_criteria": [
        "【正常】未超额：假如可退余额为 100 元，当客服发起 60 元退款，那么返回 200 且可退余额变为 40 元",
        "【边界】恰好退完：假如可退余额为 40 元，当发起 40 元退款，那么返回 200 且可退余额变为 0",
        "【异常】超额退款：假如可退余额为 40 元，当发起 41 元退款，那么返回 422，错误码 REFUND_AMOUNT_EXCEEDED",
    ],
    "open_questions": [],
    "citations": [1],
}
DESIGN = {
    "contract": {
        "method": "POST", "path": "/api/v1/refunds", "summary": "发起退款",
        "request": {"path_params": [], "query_params": [],
                    "body": [{"name": "order_id", "type": "string", "required": True, "description": "订单号"}]},
        "response": {"status": 201,
                     "body": [{"name": "refund_id", "type": "string", "required": True, "description": "退款单号"}]},
        "errors": [{"code": "REFUND_AMOUNT_EXCEEDED", "http_status": 422, "when": "超过可退余额"}],
    },
    "tasks": ["[后端] 校验函数（domain；预估 2h）", "[后端] 接入接口（router；预估 2h）",
              "[测试] 三类用例（pytest；预估 2h）"],
    "citations": [1],
}
REVIEW = {"verdict": "approve", "summary": "符合规范", "issues": [], "citations": [1]}


def _resp(payload):
    return ModelResponse(json.dumps(payload, ensure_ascii=False), prompt_tokens=10, completion_tokens=5, latency_ms=1)


def _active_requirement(api, script_provider):
    from shipcycle.seed import seed_knowledge
    seed_knowledge()
    daniel, oliver = api("daniel"), api("oliver")
    req = daniel.post("/projects/PAY/requirements",
                      {"title": "退款金额上限", "raw_text": "退款不能超过原订单金额"}).json()
    clarify = daniel.post(f"/requirements/{req['number']}/clarify").json()["run"]
    assert clarify["state"] == "awaiting_review"
    assert daniel.post(f"/requirements/{req['number']}/accept-clarification").status_code == 200
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(REVIEW))
    wf = daniel.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    spec = daniel.get(f"/requirements/{req['number']}/specs").json()[0]
    assert oliver.post(f"/specs/{spec['id']}/confirm").status_code == 200
    assert daniel.get(f"/runs/{wf['number']}").json()["state"] == "succeeded"
    assert daniel.get(f"/requirements/{req['number']}").json()["status"] == "active"
    return req


def test_approve_code_run_marks_requirement_done(api, script_provider):
    daniel = api("daniel")
    req = _active_requirement(api, script_provider)
    script_provider(*code_cycle(GOOD_REFUND))
    run = daniel.post("/runs", {"project_key": "PAY", "task": "给退款补金额上限校验",
                                "requirement": req["number"]}).json()["run"]
    assert run["state"] == "awaiting_review"
    approved = daniel.post(f"/runs/{run['id']}/approve", {"reason": "Diff 与验收一致"})
    assert approved.status_code == 200, approved.text
    assert approved.json()["state"] == "succeeded"
    assert daniel.get(f"/requirements/{req['number']}").json()["status"] == "done"
    board = daniel.get("/projects/PAY/board").json()
    item = next(it for it in board["items"] if it["requirement"]["number"] == req["number"])
    assert item["stage"] == "delivery" and item["next"]["code"] == "none"


def test_approve_unlinked_code_run_only_closes_run(api, script_provider):
    daniel = api("daniel")
    script_provider(*code_cycle(GOOD_REFUND))
    run = daniel.post("/runs", {"project_key": "PAY", "task": "给退款补金额上限校验"}).json()["run"]
    approved = daniel.post(f"/runs/{run['id']}/approve", {"reason": "无关联需求也可批准"})
    assert approved.status_code == 200, approved.text
    assert approved.json()["state"] == "succeeded"


def test_reject_code_run_repairs_when_budget_left(api, script_provider):
    daniel = api("daniel")
    script_provider(*code_cycle(GOOD_REFUND, 1))
    run = daniel.post("/runs", {"project_key": "PAY", "task": "给退款补金额上限校验"}).json()["run"]
    assert run["state"] == "awaiting_review" and run["cycle_count"] == 1
    script_provider(*code_cycle(GOOD_REFUND, 2))
    rejected = daniel.post(f"/runs/{run['id']}/reject", {"reason": "漏了边界校验"})
    assert rejected.status_code == 202, rejected.text
    body = rejected.json()["run"]
    assert body["cycle_count"] == 2
    assert body["state"] == "awaiting_review"
    cycles = daniel.get(f"/runs/{run['id']}/cycles").json()
    assert "漏了边界校验" in (cycles[1]["input"]["feedback"] or "")


def test_reject_requires_reason_and_review_state(api, script_provider):
    daniel = api("daniel")
    script_provider(*code_cycle(GOOD_REFUND))
    run = daniel.post("/runs", {"project_key": "PAY", "task": "给退款补金额上限校验"}).json()["run"]
    assert daniel.post(f"/runs/{run['id']}/resume").status_code == 409
    clarify_req = daniel.post("/projects/PAY/requirements",
                              {"title": "澄清不可批准", "raw_text": "一句话"}).json()
    clarify = daniel.post(f"/requirements/{clarify_req['number']}/clarify").json()["run"]
    assert daniel.post(f"/runs/{clarify['id']}/approve", {"reason": "不行"}).status_code == 409


def test_workflow_blocked_while_draft_awaits_confirm(api, script_provider):
    from shipcycle.seed import seed_knowledge
    seed_knowledge()
    daniel = api("daniel")
    req = daniel.post("/projects/PAY/requirements",
                      {"title": "规格互斥", "raw_text": "退款不能超过原订单金额"}).json()
    daniel.post(f"/requirements/{req['number']}/clarify")
    daniel.post(f"/requirements/{req['number']}/accept-clarification")
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(REVIEW))
    first = daniel.post(f"/requirements/{req['number']}/spec-workflow")
    assert first.status_code == 202
    again = daniel.post(f"/requirements/{req['number']}/spec-workflow")
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "WORKFLOW_IN_PROGRESS"


def test_requirement_cannot_skip_status(api):
    daniel = api("daniel")
    req = daniel.post("/projects/PAY/requirements",
                      {"title": "不能跳步", "raw_text": "一句话需求"}).json()
    r = daniel.patch(f"/requirements/{req['id']}", {"status": "done"})
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "ILLEGAL_REQUIREMENT_TRANSITION"
