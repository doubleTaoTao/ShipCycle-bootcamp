"""验收 3：未授权用户访问项目被拒绝；运行记录只对授权成员可见。"""


def test_missing_or_unknown_identity_is_401(api):
    assert api(None).get("/projects").status_code == 401
    assert api("nobody").get("/projects").json()["error"]["code"] == "UNKNOWN_USER"


def test_non_member_cannot_see_project_data(api):
    guest = api("guest")
    assert guest.get("/projects").json() == []
    r = guest.get("/projects/PAY")
    assert r.status_code == 403 and r.json()["error"]["code"] == "NOT_A_MEMBER"
    assert guest.get("/projects/PAY/requirements").status_code == 403
    assert guest.post("/projects/PAY/requirements", {"title": "x", "raw_text": "x"}).status_code == 403


def test_runs_visible_only_to_members(api):
    zhou = api("daniel")
    req = zhou.post("/projects/PAY/requirements", {"title": "t", "raw_text": "退款不能超过原订单金额"}).json()
    run = zhou.post(f"/requirements/{req['number']}/clarify").json()["run"]
    assert [x["number"] for x in zhou.get("/runs").json()] == [run["number"]]

    guest = api("guest")
    assert guest.get("/runs").json() == []
    for url in (f"/runs/{run['id']}", f"/runs/{run['number']}", f"/runs/{run['id']}/cycles",
                f"/runs/{run['id']}/model-calls", f"/runs/{run['id']}/tool-calls", f"/runs/{run['id']}/events"):
        assert guest.get(url).status_code == 403, url
    assert guest.get(f"/requirements/{req['number']}").status_code == 403
    assert guest.post(f"/runs/{run['id']}/cancel").status_code == 403


def test_role_levels_are_enforced(api):
    zhou, lin, guest = api("daniel"), api("henry"), api("guest")
    r = zhou.post("/projects/PAY/members", {"login": "guest", "role": "viewer"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "ROLE_TOO_LOW"

    assert lin.post("/projects/PAY/members", {"login": "guest", "role": "viewer"}).status_code == 201
    assert guest.get("/projects/PAY/requirements").status_code == 200  # viewer may read
    r = guest.post("/projects/PAY/requirements", {"title": "x", "raw_text": "x"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "ROLE_TOO_LOW"


def test_unknown_project_is_404(api):
    assert api("henry").get("/projects/NOPE").status_code == 404
