"""Handoff acceptance: taking over a handed-off run — resume, retry as a new run, or terminate."""
from shipcycle.store.db import new_session
from shipcycle.store.tables_core import Project, Requirement, User
from shipcycle.store.tables_runs import Run


def _insert_run(requirement_id: str | None, kind: str = "workflow", state: str = "handed_off",
                number: str = "PAY-R-900", inp: dict | None = None) -> None:
    with new_session() as s:
        proj = s.query(Project).filter_by(key="PAY").one()
        u = s.query(User).filter_by(login="daniel").one()
        s.add(Run(id=f"run-{number}", number=number, project_id=proj.id, requirement_id=requirement_id, kind=kind,
                  title="接管测试", runner="fake", state=state, stop_reason="等待人工接管", initiator_id=u.id,
                  responsible_id=u.id, trace_id="b" * 32, cycle_count=0, max_repairs=2, input=inp or {}))
        s.commit()


def _must_req_id(number: str) -> str:
    with new_session() as s:
        return s.query(Requirement).filter_by(number=number).one().id


def test_handed_off_run_can_be_terminated(api):
    daniel = api("daniel")
    req = daniel.post("/projects/PAY/requirements", {"title": "接管-终止", "raw_text": "一句话需求"}).json()
    _insert_run(_must_req_id(req["number"]), number="PAY-R-901")
    r = daniel.post("/runs/PAY-R-901/cancel", {"reason": "不再需要"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["state"] == "cancelled" and "取消" in body["stop_reason"]
    assert api("guest").post("/runs/PAY-R-901/cancel").status_code == 403
    # 已取消的终态不能再恢复
    assert daniel.post("/runs/PAY-R-901/resume").status_code == 409


def test_retry_starts_new_run_with_same_input(api):
    daniel = api("daniel")
    req = daniel.post("/projects/PAY/requirements", {"title": "接管-重跑", "raw_text": "退款不能超过原订单金额"}).json()
    first = daniel.post(f"/requirements/{req['number']}/clarify").json()["run"]
    r = daniel.post(f"/runs/{first['id']}/retry")
    assert r.status_code == 202, r.text
    second = r.json()["run"]
    assert second["id"] != first["id"] and second["number"] != first["number"]
    assert second["kind"] == "clarify" and second["requirement"]["number"] == req["number"]
    assert second["input"] == first["input"]
    # 原运行保留在历史里，不被改写
    old = daniel.get(f"/runs/{first['number']}").json()
    assert old["state"] == "awaiting_review" and old["id"] == first["id"]
    assert api("guest").post(f"/runs/{first['id']}/retry").status_code == 403


def test_retry_handed_off_workflow_creates_new_workflow_run(api):
    daniel = api("daniel")
    req = daniel.post("/projects/PAY/requirements", {"title": "接管-工作流", "raw_text": "一句话需求"}).json()
    rid = _must_req_id(req["number"])
    inp = {"requirement_id": rid, "number": req["number"], "title": req["title"], "raw_text": req["raw_text"],
           "user_story": None, "acceptance_criteria": []}
    _insert_run(rid, kind="workflow", number="PAY-R-902", inp=inp)
    r = daniel.post("/runs/PAY-R-902/retry")
    assert r.status_code == 202, r.text
    fresh = r.json()["run"]
    assert fresh["kind"] == "workflow" and fresh["input"] == inp and fresh["number"] != "PAY-R-902"
    old = daniel.get("/runs/PAY-R-902").json()
    assert old["state"] == "handed_off"


def test_retry_workflow_blocked_while_another_is_active(api):
    daniel = api("daniel")
    req = daniel.post("/projects/PAY/requirements", {"title": "接管-互斥", "raw_text": "一句话需求"}).json()
    rid = _must_req_id(req["number"])
    _insert_run(rid, kind="workflow", number="PAY-R-903")
    _insert_run(rid, kind="workflow", state="executing", number="PAY-R-904", inp={"requirement_id": rid})
    r = daniel.post("/runs/PAY-R-903/retry")
    assert r.status_code == 409, r.text
    assert r.json()["error"]["code"] == "WORKFLOW_IN_PROGRESS"


def test_live_run_can_be_handed_off(api):
    daniel = api("daniel")
    req = daniel.post("/projects/PAY/requirements", {"title": "运行中转人工", "raw_text": "一句话需求"}).json()
    _insert_run(_must_req_id(req["number"]), kind="code", state="executing", number="PAY-R-905")
    r = daniel.post("/runs/PAY-R-905/handoff", {"reason": "先停下来核对"})
    assert r.status_code == 200, r.text
    assert r.json()["state"] == "handed_off"


def test_awaiting_review_cannot_resume(api, script_provider):
    from tests.conftest import GOOD_REFUND, code_cycle
    daniel = api("daniel")
    script_provider(*code_cycle(GOOD_REFUND))
    run = daniel.post("/runs", {"project_key": "PAY", "task": "给退款补金额上限校验"}).json()["run"]
    assert run["state"] == "awaiting_review"
    r = daniel.post(f"/runs/{run['id']}/resume")
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "ILLEGAL_TRANSITION"


def test_chat_run_cannot_be_retried(api):
    daniel = api("daniel")
    sess = daniel.post("/sessions", {"project_key": "PAY"}).json()
    sent = daniel.post(f"/sessions/{sess['id']}/messages", {"content": "你好"}).json()
    run = sent["run"]
    r = daniel.post(f"/runs/{run['id']}/retry")
    assert r.status_code == 409 and r.json()["error"]["code"] == "RETRY_UNSUPPORTED"
