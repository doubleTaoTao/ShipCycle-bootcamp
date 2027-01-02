"""Unit tests for CliExecutor, stream parsers, and cli_env (Task 2)."""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import pytest

from shipcycle.engine.cli_executor import (
    CliExecutor,
    CodexStreamParser,
    DshStreamParser,
    cli_env,
)
from shipcycle.engine.runner import CodeContext, get_runner
from shipcycle.runners.workspace import Workspace

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "fake_cli.py"

CODEX_LINES = [
    json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": "完成"}}),
    json.dumps({"type": "turn.completed", "usage": {"input_tokens": 120, "output_tokens": 30}}),
    "not json",
]
DSH_LINES = [
    json.dumps({"type": "session", "sessionId": "s-1", "cwd": "/x"}),
    json.dumps({"type": "text", "text": "完成"}),
    json.dumps({"type": "status", "phase": "step_end", "turn": 1, "step": 1,
                "usage": {"inputTokens": 100, "outputTokens": 20}}),
    json.dumps({"type": "status", "phase": "step_end", "turn": 1, "step": 2,
                "usage": {"inputTokens": 20, "outputTokens": 10}}),
    json.dumps({"type": "final", "sessionId": "s-1",
                "reason": {"kind": "completed"}, "text": "完成"}),
]


# ── parser unit tests ─────────────────────────────────────────────────────────

def test_codex_parser():
    p = CodexStreamParser()
    for line in CODEX_LINES:
        p.feed(line)
    assert (p.text, p.usage, p.terminal, p.error) == ("完成", (120, 30), True, None)

    p2 = CodexStreamParser()
    p2.feed(json.dumps({"type": "turn.failed", "error": {"message": "boom"}}))
    assert p2.terminal and p2.error == "boom"


def test_dsh_parser():
    p = DshStreamParser()
    for line in DSH_LINES:
        p.feed(line)
    assert (p.text, p.usage, p.terminal, p.error) == ("完成", (120, 30), True, None)

    p2 = DshStreamParser()
    p2.feed(json.dumps({"type": "final", "reason": {
        "kind": "error", "error": {"message": "MISSING_CREDENTIAL"}}, "text": ""}))
    assert p2.terminal and p2.error == "MISSING_CREDENTIAL"


# ── workspace fixture ─────────────────────────────────────────────────────────

@pytest.fixture
def ws(tmp_path):
    repo = tmp_path / "src"
    (repo / "orders").mkdir(parents=True)
    (repo / "orders" / "refund.py").write_text("a = 1\n", encoding="utf-8")
    return Workspace.create(str(tmp_path / "ws"), "run_cli", str(repo))


def _ctx() -> CodeContext:
    class _Rec:
        def model_call(self, *a, **kw): ...
        def tool_call(self, *a, **kw): ...
    return CodeContext(task="补校验", feedback=None, recorder=_Rec(), cycle_seq=1)


ctx = _ctx()


def _argv(cli: str, mode: str) -> list[str]:
    return [sys.executable, str(FIXTURE), cli, mode]


def make_executor(cli: str, mode: str, **kw) -> CliExecutor:
    parser = DshStreamParser if cli == "dsh" else CodexStreamParser
    return CliExecutor(
        name=f"cli-{cli}",
        argv=_argv(cli, mode),
        timeout_s=kw.get("timeout_s", 30),
        stall_s=kw.get("stall_s", 30),
        env={},
        parser_factory=parser,
    )


# ── executor integration tests ────────────────────────────────────────────────

@pytest.mark.parametrize("cli", ["codex", "dsh"])
def test_cli_good_reports_changes(ws, cli):
    art = make_executor(cli, "good").run_code(ctx, ws)
    assert art.stop == "completed" and art.changed_files == ["orders/refund.py"]
    assert (art.final_content, art.prompt_tokens, art.completion_tokens) == ("完成", 120, 30)


def test_prompt_goes_through_stdin(ws):
    make_executor("dsh", "echo_prompt").run_code(ctx, ws)
    assert "补校验" in (ws.root / "prompt.txt").read_text(encoding="utf-8")


def test_cli_failure_stops_with_cli_error(ws):
    art = make_executor("codex", "fail").run_code(ctx, ws)
    assert art.stop == "cli_error"


def test_cli_timeout(ws):
    art = make_executor("codex", "sleep").run_code(ctx, ws, timeout_s=1)
    assert art.stop == "timeout"


def test_cancel_stops_a_silent_cli_before_stall_timeout(ws):
    start = time.monotonic()
    task = CodeContext(task="x", feedback=None, recorder=None, cycle_seq=1,
                       cancelled=lambda: time.monotonic() - start > 0.2)
    result = make_executor("codex", "sleep").run_code(task, ws)
    assert result.stop == "cancelled" and time.monotonic() - start < 5


def test_cli_unavailable_binary(ws):
    art = CliExecutor(
        "cli-dsh", ["no-such-dsh-binary", "--json"], 30, 30, {}, DshStreamParser,
    ).run_code(ctx, ws)
    assert art.stop == "cli_error" and "no-such-dsh-binary" in art.final_content


def test_cli_no_terminal_still_completes(ws):
    art = make_executor("dsh", "no_terminal").run_code(ctx, ws)
    assert art.stop == "completed"


def test_cli_kills_child_process_tree(ws):
    start = time.monotonic()
    art = make_executor("dsh", "spawn_child").run_code(ctx, ws, timeout_s=3)
    assert art.stop == "timeout" and time.monotonic() - start < 15


# ── cli_env unit tests ────────────────────────────────────────────────────────

def _settings_with_key(deepseek_key: str = "", codex_key: str = ""):
    from shipcycle.config import Settings
    return Settings(deepseek_api_key=deepseek_key, cli_codex_api_key=codex_key)


def test_cli_env_dsh_home_and_deepseek_key(ws, monkeypatch):
    monkeypatch.setenv("HTTP_PROXY", "http://proxy:8080")
    env = cli_env("cli-dsh", _settings_with_key("sk-x"), "run_1", str(ws.root.parent))
    assert env["DEEPSEEK_API_KEY"] == "sk-x"
    assert env["HTTP_PROXY"] == "http://proxy:8080"
    assert env["DSH_HOME"].replace("\\", "/").endswith("run_1/home/dsh")
    assert "repo" not in env["DSH_HOME"]


def test_cli_env_codex_key_overrides_host(ws, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "host-key")
    monkeypatch.setenv("CODEX_HOME", "host-home")
    monkeypatch.setenv("OPENAI_BASE_URL", "https://host.invalid/v1")
    env = cli_env("cli-codex", _settings_with_key(codex_key="sk-c"), "run_1", str(ws.root.parent))
    assert env["OPENAI_API_KEY"] == "sk-c"
    assert env["CODEX_API_KEY"] == "sk-c"
    assert Path(env["CODEX_HOME"]) == ws.root.parent / "run_1" / "home" / "codex"
    assert Path(env["CODEX_HOME"]).is_dir()
    assert "OPENAI_BASE_URL" not in env


def test_codex_inherits_host_login_and_windows_shell_environment(ws, monkeypatch):
    host = str(ws.root.parent / "host home")
    monkeypatch.setenv("CODEX_HOME", host)
    monkeypatch.setenv("SYSTEMDRIVE", "C:")
    monkeypatch.setenv("OPENAI_BASE_URL", "https://host.invalid/v1")
    monkeypatch.setenv("OPENAI_API_KEY", "host-key")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "other-key")
    monkeypatch.setenv("GITEA_TOKEN", "test-token")
    env = cli_env("cli-codex", _settings_with_key(), "run_1", str(ws.root.parent))
    assert env["CODEX_HOME"] == host
    assert env["OPENAI_BASE_URL"] == "https://host.invalid/v1"
    assert env["OPENAI_API_KEY"] == "host-key"
    assert env["SYSTEMDRIVE"] == "C:"
    assert not {"DEEPSEEK_API_KEY", "GITEA_TOKEN"} & env.keys()
    monkeypatch.delenv("CODEX_HOME")
    assert "CODEX_HOME" not in cli_env("cli-codex", _settings_with_key(), "run_1", str(ws.root.parent))


def test_missing_codex_provider_env_identifies_the_setting(ws):
    result = make_executor("codex", "missing_env").run_code(ctx, ws)
    assert result.stop == "cli_error" and "OPENAI_API_KEY" in result.final_content


def test_host_login_is_consumed_only_by_codex(ws, monkeypatch):
    home = ws.root.parent / "codex-profile"
    home.mkdir()
    (home / "auth.json").write_text('{"OPENAI_API_KEY":"private-test-value"}', encoding="utf-8")
    monkeypatch.setenv("CODEX_HOME", str(home))
    for key in ("OPENAI_API_KEY", "CODEX_API_KEY"):
        monkeypatch.delenv(key, raising=False)
    env = cli_env("cli-codex", _settings_with_key(), "run_1", str(ws.root.parent))
    assert env["CODEX_HOME"] == str(home)
    assert not {"OPENAI_API_KEY", "CODEX_API_KEY"} & env.keys()


def test_dsh_messages_endpoint_is_separate_from_chat_completions(ws):
    settings = _settings_with_key("key")
    settings.deepseek_base_url = "https://api.deepseek.com"
    env = cli_env("cli-dsh", settings, "run_1", str(ws.root.parent))
    assert "DEEPSEEK_BASE_URL" not in env
    settings.cli_dsh_base_url = "https://host.invalid/anthropic"
    env = cli_env("cli-dsh", settings, "run_1", str(ws.root.parent))
    assert env["DEEPSEEK_BASE_URL"] == "https://host.invalid/anthropic"


def test_unquoted_executable_path_with_spaces_is_one_argument(tmp_path):
    binary = tmp_path / "DeepSeek Harness" / "dsh.cmd"
    binary.parent.mkdir()
    binary.touch()
    settings = _settings_with_key()
    settings.cli_dsh_bin = str(binary)
    runner = get_runner("cli-dsh", None, settings)
    assert Path(runner.argv[0]) == binary
    assert runner.argv[1] == "--profile"


@pytest.mark.parametrize("cli", ["dsh", "codex"])
def test_terminal_event_allows_normal_process_cleanup(ws, cli):
    result = make_executor(cli, "cleanup").run_code(ctx, ws)
    assert result.stop == "completed"
    assert result.changed_files == ["clean_exit.txt"]


def test_codex_completed_before_forced_cleanup_keeps_result(ws):
    result = make_executor("codex", "slow_exit").run_code(ctx, ws, timeout_s=2)
    assert result.stop == "completed" and result.changed_files == ["orders/refund.py"]
    assert (result.final_content, result.prompt_tokens, result.completion_tokens) == ("完成", 120, 30)


def test_real_nonzero_exit_after_success_is_still_an_error(ws):
    result = make_executor("codex", "late_failure").run_code(ctx, ws)
    assert result.stop == "cli_error" and "退出码 3" in result.final_content


@pytest.mark.parametrize(("cli", "mode", "diagnostic"), [
    ("dsh", "private_error", "HTTP_404"),
    ("codex", "auth_stderr", "codex login"),
    ("codex", "failed_zero", "codex login"),
])
def test_process_diagnostics_are_actionable_and_private(ws, cli, mode, diagnostic):
    result = make_executor(cli, mode).run_code(ctx, ws)
    assert result.stop == "cli_error"
    assert diagnostic in result.final_content
    assert "sk-example" not in result.final_content and "private-text" not in result.final_content


def test_recovered_codex_stream_with_noise(ws):
    result = make_executor("codex", "recovered").run_code(ctx, ws)
    assert result.stop == "completed" and result.final_content == "完成"


def test_timeout_includes_blocked_stdin(ws):
    large = CodeContext(task="a" * 1_000_000, feedback=None, recorder=None, cycle_seq=1)
    start = time.monotonic()
    result = make_executor("dsh", "blocked_input").run_code(large, ws, timeout_s=1, stall_s=30)
    assert result.stop == "timeout" and "总超时" in result.final_content
    assert time.monotonic() - start < 3.5
