"""Task 7: publish_changes via GitProvider — commit, PR, local CI, failure path."""
from shipcycle.engine.git_provider import GitError
from tests.conftest import GOOD_REFUND, code_cycle


class BrokenGit:
    name = "broken"

    def commit(self, branch, files, message):
        raise GitError("HTTP 503")

    def open_pr(self, branch, title, body):
        raise GitError("HTTP 503")

    def diff_url(self, pr, run_id):
        return f"/api/v1/runs/{run_id}/diff"


def test_passed_run_commits_and_opens_pr(api, script_provider):
    script_provider(*code_cycle(GOOD_REFUND))
    run = api("daniel").post("/runs", {"project_key": "PAY", "task": "补校验"}).json()["run"]
    assert run["state"] == "awaiting_review" and run["ci_status"] == "pass"
    assert run["head_sha"].startswith("fake-") and run["pr_url"].startswith("fake://pulls/")
    diff = api("daniel").get(f"/runs/{run['id']}/diff").json()
    assert diff["files"] == ["orders/refund.py"] and diff["branch"] == f"ai/run-{run['number']}"
    assert "REFUND_AMOUNT_EXCEEDED" in diff["patch"] and diff["diff_url"] == f"/api/v1/runs/{run['id']}/diff"


def test_git_failure_hands_off(api, script_provider, monkeypatch):
    monkeypatch.setattr("shipcycle.engine.executor.get_git_provider", lambda s: BrokenGit())
    script_provider(*code_cycle(GOOD_REFUND))
    run = api("daniel").post("/runs", {"project_key": "PAY", "task": "补校验"}).json()["run"]
    assert run["state"] == "handed_off" and run["stop_reason"].startswith("提交失败：")
