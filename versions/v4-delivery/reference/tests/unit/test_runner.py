"""Unit tests for the Runner protocol and HarnessRunner (Task 1)."""
import pytest

from shipcycle.runners.providers.fake import FakeProvider
from tests.conftest import GOOD_REFUND, code_cycle


class _Recorder:  # collects nothing; the unit test only checks the artifact
    def model_call(self, round_no, resp, error=None): ...
    def tool_call(self, round_no, rec): ...


class _Ctx:
    task = "给退款补金额上限校验"
    feedback = None
    recorder = _Recorder()
    cycle_seq = 1


def test_harness_runner_returns_artifact(tmp_path):
    from shipcycle.config import get_settings
    from shipcycle.engine.runner import CodeContext, get_runner
    from shipcycle.runners.workspace import Workspace

    repo = tmp_path / "src"
    (repo / "orders").mkdir(parents=True)
    (repo / "orders" / "refund.py").write_text("a = 1\n", encoding="utf-8")
    ws = Workspace.create(str(tmp_path / "ws"), "run_r", str(repo))

    provider = FakeProvider(list(code_cycle(GOOD_REFUND)))
    settings = get_settings()
    ctx = CodeContext(task=_Ctx.task, feedback=None, recorder=_Recorder(), cycle_seq=1)
    art = get_runner("harness", provider, settings).run_code(ctx, ws)
    assert art.stop == "completed" and art.changed_files == ["orders/refund.py"]
    assert art.rounds == 2 and art.final_content == "已完成修改"
    assert (art.prompt_tokens, art.completion_tokens) == (200, 50)


def test_harness_runner_uses_feedback_when_present(tmp_path):
    from shipcycle.engine.runner import CodeContext, get_runner
    from shipcycle.runners.workspace import Workspace

    repo = tmp_path / "src"
    (repo / "orders").mkdir(parents=True)
    (repo / "orders" / "refund.py").write_text("a = 1\n", encoding="utf-8")
    ws = Workspace.create(str(tmp_path / "ws"), "run_f", str(repo))

    provider = FakeProvider(list(code_cycle(GOOD_REFUND)))
    ctx = CodeContext(task=_Ctx.task, feedback="评审打回，请按意见修复", recorder=_Recorder(), cycle_seq=2)
    art = get_runner("harness", provider, settings_with_ws(str(tmp_path / "ws"))).run_code(ctx, ws)
    assert art.stop == "completed"


def settings_with_ws(ws_dir: str):
    """Settings whose sample-repo resolution never runs: the workspace already exists."""
    from shipcycle.config import Settings
    return Settings(workspaces_dir=ws_dir, harness_timeout_s=60, command_timeout_s=30)


def test_get_runner_rejects_unknown_name():
    from shipcycle.config import get_settings
    from shipcycle.engine.runner import get_runner
    from shipcycle.runners.providers.fake import FakeProvider

    with pytest.raises(ValueError):
        get_runner("shell", FakeProvider([]), get_settings())
