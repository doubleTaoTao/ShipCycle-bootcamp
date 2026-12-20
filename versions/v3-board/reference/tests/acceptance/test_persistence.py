"""验收 1：新建项目和需求后，刷新页面仍能查询记录。"""


def test_project_and_requirement_survive_refresh(api, db):
    lin = api("henry")
    r = lin.post("/projects", {"key": "crm", "name": "客户中心", "description": "会员与工单"})
    assert r.status_code == 201, r.text
    assert r.json()["key"] == "CRM" and r.json()["my_role"] == "owner"

    r = lin.post("/projects/CRM/requirements", {"title": "会员积分过期提醒", "raw_text": "积分快过期时提醒用户"})
    assert r.status_code == 201, r.text
    number = r.json()["number"]
    assert number == "CRM-1"

    db()  # refresh: drop the engine and reconnect to the same database file

    lin = api("henry")
    assert "CRM" in [p["key"] for p in lin.get("/projects").json()]
    listed = lin.get("/projects/CRM/requirements").json()
    assert [x["number"] for x in listed] == ["CRM-1"]
    detail = lin.get(f"/requirements/{number}").json()
    assert detail["title"] == "会员积分过期提醒"
    assert detail["raw_text"] == "积分快过期时提醒用户"
    assert detail["created_by"]["login"] == "henry"


def test_requirement_numbers_are_sequential_per_project(api):
    zhou = api("daniel")
    nums = [zhou.post("/projects/PAY/requirements", {"title": f"需求{i}", "raw_text": "x"}).json()["number"]
            for i in range(3)]
    assert nums == ["PAY-1", "PAY-2", "PAY-3"]


def test_duplicate_project_key_rejected(api):
    r = api("henry").post("/projects", {"key": "PAY", "name": "重复"})
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "PROJECT_EXISTS"
