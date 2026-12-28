#!/usr/bin/env python3
"""Fake CLI binary for CliExecutor unit tests.
Usage: python fake_cli.py <codex|dsh> <mode>
Reads prompt from stdin; writes events to stdout; optionally modifies cwd files.
Modes: good | outside | fail | no_terminal | sleep | echo_prompt | env | spawn_child
"""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

# On Windows the default pipe encoding is cp936/GBK; force UTF-8.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stdin, "reconfigure"):
    sys.stdin.reconfigure(encoding="utf-8", errors="replace")

cli = sys.argv[1]   # codex | dsh
mode = sys.argv[2]  # see modes above

if mode == "blocked_input":
    time.sleep(4)
prompt = sys.stdin.read()


def _out(event: dict) -> None:
    print(json.dumps(event, ensure_ascii=False), flush=True)


def _good_events(text: str = "完成") -> None:
    if cli == "codex":
        _out({"type": "thread.started"})
        _out({"type": "item.completed", "item": {"type": "agent_message", "text": text}})
        _out({"type": "turn.completed", "usage": {"input_tokens": 120, "output_tokens": 30}})
    else:  # dsh
        _out({"type": "session", "sessionId": "s-1", "cwd": os.getcwd()})
        _out({"type": "text", "text": text})
        _out({"type": "status", "phase": "step_end", "turn": 1, "step": 1,
              "usage": {"inputTokens": 100, "outputTokens": 20}})
        _out({"type": "status", "phase": "step_end", "turn": 1, "step": 2,
              "usage": {"inputTokens": 20, "outputTokens": 10}})
        _out({"type": "final", "sessionId": "s-1",
              "reason": {"kind": "completed"}, "text": text})


def _write_refund() -> None:
    """Apply the same amount-cap fix as conftest GOOD_REFUND."""
    p = Path("orders") / "refund.py"
    if not p.exists():
        return
    content = p.read_text(encoding="utf-8")
    marker = "    order.refunded += amount"
    guard = ("    if amount > order.paid - order.refunded:\n"
             "        raise RefundError('REFUND_AMOUNT_EXCEEDED', status=422)\n"
             "    order.refunded += amount")
    if marker in content:
        p.write_text(content.replace(marker, guard), encoding="utf-8")
    else:
        p.write_text(content + "\n# cli-patched\n", encoding="utf-8")


if mode == "good":
    _write_refund()
    _good_events()

elif mode == "outside":
    _write_refund()
    Path("docs").mkdir(exist_ok=True)
    Path("docs/notes.md").write_text("x", encoding="utf-8")
    _good_events()

elif mode == "fail":
    if cli == "codex":
        _out({"type": "turn.failed", "error": {"message": "auth failed"}})
    else:
        _out({"type": "final", "sessionId": "s-1",
              "reason": {"kind": "error", "error": {"message": "auth failed"}}, "text": ""})
    sys.exit(2)

elif mode == "cleanup":
    _good_events()
    time.sleep(0.5)
    Path("clean_exit.txt").write_text("ok", encoding="utf-8")

elif mode == "slow_exit":
    _write_refund()
    _good_events()
    time.sleep(30)

elif mode == "late_failure":
    _good_events()
    sys.exit(3)

elif mode == "failed_zero":
    _out({"type": "turn.failed", "error": {"message": "Not logged in. Run codex login"}})

elif mode == "missing_env":
    _out({"type": "turn.failed", "error": {"message": "Missing environment variable: `OPENAI_API_KEY`."}})
    sys.exit(1)

elif mode == "private_error":
    _out({"type": "final", "reason": {"kind": "error", "error": {
        "code": "HTTP_404", "message": "Not Found sk-example-never-display private-text"}}})
    sys.exit(1)

elif mode == "auth_stderr":
    print("Not logged in. Run codex login. private-text", file=sys.stderr)
    sys.exit(1)

elif mode == "recovered":
    _out(None)
    _out({"type": "error", "message": "Reconnecting 1/5"})
    _good_events()

elif mode == "no_terminal":
    # exits 0 but emits no terminal event
    _write_refund()
    sys.exit(0)

elif mode == "sleep":
    Path("started.txt").touch()
    time.sleep(10)

elif mode == "echo_prompt":
    Path("prompt.txt").write_text(prompt, encoding="utf-8")
    _good_events()

elif mode == "env":
    result = {
        "has_deepseek_key": "DEEPSEEK_API_KEY" in os.environ,
        "dsh_home": os.environ.get("DSH_HOME", ""),
        "http_proxy": os.environ.get("HTTP_PROXY", ""),
    }
    Path("env.json").write_text(json.dumps(result), encoding="utf-8")
    _good_events()

elif mode == "spawn_child":
    subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    time.sleep(60)  # will be killed by kill_tree before this completes

else:
    print(f"unknown mode: {mode}", file=sys.stderr)
    sys.exit(1)
