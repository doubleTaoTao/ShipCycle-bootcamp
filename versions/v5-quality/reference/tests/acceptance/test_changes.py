"""Task 7: /diff and /changes endpoints."""
from tests.conftest import GOOD_REFUND, code_cycle


def test_changes_list_has_rollback_command(api, script_provider):
    script_provider(*code_cycle(GOOD_REFUND))
    run = api("daniel").post("/runs", {"project_key": "PAY", "task": "补校验"}).json()["run"]
    rows = api("daniel").get(f"/runs/{run['id']}/changes").json()
    assert rows[0]["rollback_command"] == f"git revert {run['head_sha']}"


def test_diff_requires_membership_and_existing_change(api, script_provider):
    script_provider(*code_cycle(GOOD_REFUND))
    run = api("daniel").post("/runs", {"project_key": "PAY", "task": "补校验"}).json()["run"]
    # non-member gets 403
    assert api("guest").get(f"/runs/{run['id']}/diff").status_code == 403
    # clarify run has no code change → 404 CHANGES_NOT_FOUND
    req = api("daniel").post("/projects/PAY/requirements",
                             {"title": "clarify test", "raw_text": "some text"}).json()
    clarify = api("daniel").post(f"/requirements/{req['number']}/clarify").json()["run"]
    assert api("daniel").get(f"/runs/{clarify['id']}/diff").json()["error"]["code"] == "CHANGES_NOT_FOUND"
