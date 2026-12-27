"""Board acceptance: board endpoint, requirement detail board field, project-level specs list."""
import json

import pytest

from shipcycle.runners.providers.base import ModelResponse
from shipcycle.seed import seed_knowledge
from shipcycle.store.db import new_session
from shipcycle.store.tables_core import Project, Requirement, User
from shipcycle.store.tables_runs import Run
from shipcycle.store.tables_specs import WorkflowStep
from tests.conftest import GOOD_REFUND, active_requirement, code_cycle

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


@pytest.fixture(autouse=True)
def _corpus(db):
    """Workflow steps retrieve from the seeded corpus; the base db fixture leaves it empty."""
    seed_knowledge()


def _resp(payload):
    return ModelResponse(json.dumps(payload, ensure_ascii=False), prompt_tokens=10, completion_tokens=5, latency_ms=1)


def _new_req(u, title="退款接口增加金额上限校验", raw="退款不能超过原订单金额"):
    r = u.post("/projects/PAY/requirements", {"title": title, "raw_text": raw})
    assert r.status_code == 201, r.text
    return r.json()


def _item(board, number):
    return next(it for it in board["items"] if it["requirement"]["number"] == number)


def _clarify_and_accept(api):
    daniel = api("daniel")
    req = _new_req(daniel)
    run = daniel.post(f"/requirements/{req['number']}/clarify").json()["run"]
    assert run["state"] == "awaiting_review", run
    acc = daniel.post(f"/requirements/{req['number']}/accept-clarification", {"tasks": [0]})
    assert acc.status_code == 200, acc.text
    return req


def _draft_spec(api, script_provider):
    daniel = api("daniel")
    req = _clarify_and_accept(api)
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(REVIEW))
    r = daniel.post(f"/requirements/{req['number']}/spec-workflow")
    assert r.status_code == 202, r.text
    assert r.json()["run"]["state"] == "awaiting_review"
    return req


def test_board_requires_membership(api):
    guest = api("guest")
    r = guest.get("/projects/PAY/board")
    assert r.status_code == 403, r.text
    assert r.json()["error"]["code"] == "NOT_A_MEMBER"


def test_board_requires_login(api):
    r = api(None).get("/projects/PAY/board")
    assert r.status_code == 401
    assert "error" in r.json()


def test_board_rows_follow_requirement_and_runs(api):
    daniel = api("daniel")
    req = _new_req(daniel)
    board = daniel.get("/projects/PAY/board").json()
    it = _item(board, req["number"])
    assert (it["stage"], it["next"]["code"]) == ("decision", "clarify")
    assert it["requirement"]["title"] == req["title"] and it["latest_run"] is None and it["latest_spec"] is None

    run = daniel.post(f"/requirements/{req['number']}/clarify").json()["run"]
    it = _item(daniel.get("/projects/PAY/board").json(), req["number"])
    assert (it["stage"], it["phase"], it["next"]["code"]) == ("review", 2, "accept_clarification")
    assert it["latest_run"]["number"] == run["number"] and it["latest_run"]["kind"] == "clarify"

    daniel.post(f"/requirements/{req['number']}/accept-clarification", {"tasks": [0]})
    it = _item(daniel.get("/projects/PAY/board").json(), req["number"])
    assert (it["stage"], it["next"]["code"]) == ("decision", "start_workflow")


def test_board_actionable_depends_on_role(api, script_provider):
    req = _draft_spec(api, script_provider)
    daniel, oliver = api("daniel"), api("oliver")
    d_board = daniel.get("/projects/PAY/board").json()
    o_board = oliver.get("/projects/PAY/board").json()
    d_it, o_it = _item(d_board, req["number"]), _item(o_board, req["number"])
    assert d_it["stage"] == o_it["stage"] == "review"
    assert d_it["next"]["code"] == o_it["next"]["code"] == "confirm_spec"
    assert d_it["next"]["label"] == "待确认规格包 v1" and d_it["next"]["min_role"] == "maintainer"
    assert d_it["next"]["actionable"] is False and o_it["next"]["actionable"] is True
    assert d_it["latest_spec"]["status"] == "draft" and d_it["latest_spec"]["version"] == 1
    assert o_board["summary"]["actionable"] == d_board["summary"]["actionable"] + 1


def test_board_summary_counts_match_items(api, script_provider):
    _draft_spec(api, script_provider)
    board = api("oliver").get("/projects/PAY/board").json()
    items, summary = board["items"], board["summary"]
    for stage in ("decision", "working", "review", "delivery"):
        assert summary[stage] == sum(1 for it in items if it["stage"] == stage)
    waiting = [it for it in items if it["stage"] in ("decision", "review")]
    decision = [it for it in items if it["stage"] == "decision"]
    assert summary["actionable"] == sum(1 for it in waiting if it["next"]["actionable"])
    assert summary["error"] == sum(
        1 for it in decision if it["next"]["tone"] == "error" or it["next"]["code"] == "resolve_handoff")


def test_board_workflow_step_progress(api, script_provider):
    daniel = api("daniel")
    req = _clarify_and_accept(api)
    with new_session() as s:
        proj = s.query(Project).filter_by(key="PAY").one()
        req_row = s.query(Requirement).filter_by(number=req["number"]).one()
        u = s.query(User).filter_by(login="daniel").one()
        run = Run(id="run-wf-1", number="PAY-R-900", project_id=proj.id, requirement_id=req_row.id, kind="workflow",
                  title="规格：退款", runner="fake", state="executing", initiator_id=u.id, responsible_id=u.id,
                  trace_id="a" * 32, cycle_count=0, max_repairs=2)
        s.add(run)
        s.flush()
        for seq, (key, status) in enumerate([("analyze", "passed"), ("design", "running"), ("review", "pending")], 1):
            s.add(WorkflowStep(id=f"wst-{seq}", run_id=run.id, step_key=key, seq=seq, status=status))
        s.commit()
    it = _item(daniel.get("/projects/PAY/board").json(), req["number"])
    assert (it["stage"], it["phase"], it["next"]["code"]) == ("working", 3, "watch_run")
    assert it["next"]["label"] == "规格工作流 · 设计 2/3"
    assert it["latest_run"]["step_index"] == 2 and it["latest_run"]["step_total"] == 3


def test_requirement_detail_includes_board_next(api, script_provider):
    req = _draft_spec(api, script_provider)
    oliver = api("oliver")
    detail = oliver.get(f"/requirements/{req['number']}").json()
    it = _item(oliver.get("/projects/PAY/board").json(), req["number"])
    assert detail["board"] == {"stage": it["stage"], "phase": it["phase"], "next": it["next"]}
    assert detail["board"]["next"]["code"] == "confirm_spec" and detail["board"]["next"]["actionable"] is True


def test_board_project_isolation(api):
    henry = api("henry")
    pay_req = _new_req(henry, title="PAY 需求")
    mall = henry.post("/projects/MALL/requirements", {"title": "MALL 需求", "raw_text": "商城需求"})
    assert mall.status_code == 201, mall.text
    pay_board = henry.get("/projects/PAY/board").json()
    numbers = {it["requirement"]["number"] for it in pay_board["items"]}
    assert pay_req["number"] in numbers and mall.json()["number"] not in numbers
    assert all(it["requirement"]["number"].startswith("PAY-") for it in pay_board["items"])


def test_specs_list_requires_membership_and_returns_packages(api, script_provider):
    req = _draft_spec(api, script_provider)
    oliver = api("oliver")
    listed = oliver.get("/projects/PAY/specs").json()
    assert len(listed) == 1 and listed[0]["requirement"]["number"] == req["number"]
    assert listed[0]["status"] == "draft" and listed[0]["version"] == 1
    assert oliver.get("/projects/PAY/specs?status=confirmed").json() == []
    assert oliver.get("/projects/PAY/specs?status=draft").json()[0]["id"] == listed[0]["id"]
    assert api("guest").get("/projects/PAY/specs").status_code == 403
    sp_id = listed[0]["id"]
    assert oliver.post(f"/specs/{sp_id}/confirm").status_code == 200
    confirmed = oliver.get("/projects/PAY/specs?status=confirmed").json()
    assert len(confirmed) == 1 and confirmed[0]["id"] == sp_id
    assert oliver.get("/projects/PAY/specs?status=draft").json() == []
    assert api("henry").get("/projects/MALL/specs").json() == []


def test_board_ci_status_pending_for_verifying_code_run(api, script_provider, monkeypatch):
    from shipcycle.config import get_settings
    monkeypatch.setenv("CI_PROVIDER", "fake")
    monkeypatch.setenv("CI_HOOK_TOKEN", "t0k3n")
    monkeypatch.setenv("GIT_PROVIDER", "fake")
    get_settings.cache_clear()
    try:
        req = active_requirement(api, script_provider)
        script_provider(*code_cycle(GOOD_REFUND))
        run = api("daniel").post(f"/requirements/{req['number']}/code-tasks", {}).json()["run"]
        assert run["state"] == "verifying", f"expected verifying, got {run['state']}"
        board = api("daniel").get("/projects/PAY/board").json()
        it = _item(board, req["number"])
        assert it["ci_status"] == "pending", f"expected pending, got {it['ci_status']}"
        assert it["stage"] == "working"
    finally:
        get_settings.cache_clear()
