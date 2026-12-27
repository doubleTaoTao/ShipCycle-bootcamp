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
from shipcycle.engine.runner import CodeContext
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
    env = cli_env("cli-codex", _settings_with_key(codex_key="sk-c"), "run_1", str(ws.root.parent))
    assert env["OPENAI_API_KEY"] == "sk-c"
    assert env["CODEX_API_KEY"] == "sk-c"
