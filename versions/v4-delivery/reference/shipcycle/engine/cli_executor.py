"""CliExecutor: drives external CLI tools (dsh, codex) as Runner implementations."""
from __future__ import annotations

import json
import os
import queue
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from pathlib import Path
from subprocess import PIPE
from typing import TYPE_CHECKING

from shipcycle.engine.runner import RunArtifact
from shipcycle.runners.workspace import _sandbox_env

if TYPE_CHECKING:
    from shipcycle.config import Settings
    from shipcycle.engine.runner import CodeContext
    from shipcycle.runners.workspace import Workspace

# argv skeletons (binary excluded; prompt via stdin with trailing "-")
CLI_PROFILES: dict[str, list[str]] = {
    "cli-dsh": [
        "--profile", "headless", "--json",
        "--permission-mode", "workspace-write",
        "--approval-policy", "never", "-",
    ],
    "cli-codex": [
        "exec", "--json", "--sandbox", "workspace-write",
        "--skip-git-repo-check", "-",
    ],
}

# env vars forwarded from parent when present
_PROXY_AND_CERT_KEYS = (
    "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY",
    "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE",
    "APPDATA", "LOCALAPPDATA",
)


# ── stream parsers ────────────────────────────────────────────────────────────

class CodexStreamParser:
    """Parse Codex 0.167.0 JSON event lines."""

    def __init__(self) -> None:
        self.text: str | None = None
        self.usage: tuple[int | None, int | None] = (None, None)
        self.terminal: bool = False
        self.error: str | None = None

    def feed(self, line: str) -> None:
        try:
            e = json.loads(line)
        except (json.JSONDecodeError, ValueError):
            return
        t = e.get("type", "")
        if t == "item.completed":
            item = e.get("item") or {}
            if item.get("type") == "agent_message":
                self.text = item.get("text")
        elif t == "turn.completed":
            self.terminal = True
            u = e.get("usage") or {}
            self.usage = (u.get("input_tokens"), u.get("output_tokens"))
        elif t == "turn.failed":
            self.terminal = True
            self.error = (e.get("error") or {}).get("message")
        elif t == "error":
            self.error = e.get("message")


class DshStreamParser:
    """Parse dsh 0.3.0-rc.5 JSON event lines."""

    def __init__(self) -> None:
        self.text: str | None = None
        self.usage: tuple[int | None, int | None] = (None, None)
        self.terminal: bool = False
        self.error: str | None = None
        self._in: int = 0
        self._out: int = 0
        self._has_usage: bool = False

    def feed(self, line: str) -> None:
        try:
            e = json.loads(line)
        except (json.JSONDecodeError, ValueError):
            return
        t = e.get("type", "")
        if t == "text":
            self.text = e.get("text")
        elif t == "status":
            if e.get("phase") == "step_end":
                u = e.get("usage")
                if isinstance(u, dict):
                    self._in += u.get("inputTokens", 0)
                    self._out += u.get("outputTokens", 0)
                    self._has_usage = True
        elif t == "final":
            self.terminal = True
            reason = e.get("reason") or {}
            if reason.get("kind") == "completed":
                self.text = e.get("text") or self.text
            else:
                self.error = (reason.get("error") or {}).get("message")
        elif t == "error":
            self.error = e.get("message")
        if self._has_usage:
            self.usage = (self._in, self._out)


# ── process helpers ───────────────────────────────────────────────────────────

def _popen_flags() -> dict:
    if sys.platform == "win32":
        return {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP}
    return {"start_new_session": True}


def kill_tree(proc: subprocess.Popen) -> None:
    """Kill process and its children."""
    try:
        if sys.platform == "win32":
            subprocess.run(
                ["taskkill", "/T", "/F", "/PID", str(proc.pid)],
                check=False, capture_output=True,
            )
        else:
            import signal
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except Exception:  # noqa: BLE001
        pass
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        pass


# ── env builder ───────────────────────────────────────────────────────────────

def cli_env(name: str, settings: Settings, run_id: str, workspaces_dir: str) -> dict[str, str]:
    """Build subprocess env for a CLI runner, rooted in _sandbox_env."""
    env = _sandbox_env()
    for key in _PROXY_AND_CERT_KEYS:
        if key in os.environ:
            env[key] = os.environ[key]

    if name == "cli-dsh":
        env["DSH_HOME"] = str(Path(workspaces_dir) / run_id / "home" / "dsh")
        if settings.deepseek_api_key:
            env["DEEPSEEK_API_KEY"] = settings.deepseek_api_key
        if settings.deepseek_base_url:
            env["DEEPSEEK_BASE_URL"] = settings.deepseek_base_url
    elif name == "cli-codex":
        env["CODEX_HOME"] = str(Path(workspaces_dir) / run_id / "home" / "codex")
        if settings.cli_codex_api_key:
            env.pop("OPENAI_API_KEY", None)
            env["OPENAI_API_KEY"] = settings.cli_codex_api_key
            env["CODEX_API_KEY"] = settings.cli_codex_api_key
        else:
            for k in ("OPENAI_API_KEY", "CODEX_API_KEY"):
                if k in os.environ:
                    env[k] = os.environ[k]
    return env


# ── executor ──────────────────────────────────────────────────────────────────

class CliExecutor:
    """Runner implementation that drives an external CLI via subprocess."""

    def __init__(
        self,
        name: str,
        argv: list[str],
        timeout_s: int,
        stall_s: int,
        env: dict[str, str],
        parser_factory: Callable[[], CodexStreamParser | DshStreamParser],
        _settings: Settings | None = None,
    ) -> None:
        self.name = name
        self.argv = argv
        self.timeout_s = timeout_s
        self.stall_s = stall_s
        self.env = env
        self.parser_factory = parser_factory
        self._settings = _settings

    def _build_env(self, ws: Workspace) -> dict[str, str]:
        if self._settings is not None:
            run_id = ws.root.parent.name
            ws_dir = str(ws.root.parent.parent)
            return cli_env(self.name, self._settings, run_id, ws_dir)
        return self.env if self.env else _sandbox_env()

    def run_code(
        self,
        ctx: CodeContext,
        ws: Workspace,
        timeout_s: int | None = None,
        stall_s: int | None = None,
    ) -> RunArtifact:
        _timeout = timeout_s if timeout_s is not None else self.timeout_s
        _stall = stall_s if stall_s is not None else self.stall_s
        prompt = ctx.task if ctx.feedback is None else f"{ctx.task}\n\n{ctx.feedback}"
        parser = self.parser_factory()
        q: queue.Queue[str | None] = queue.Queue()
        stderr_parts: list[str] = []

        try:
            proc = subprocess.Popen(
                self.argv,
                cwd=str(ws.root),
                env=self._build_env(ws),
                stdin=PIPE, stdout=PIPE, stderr=PIPE,
                text=True, encoding="utf-8", errors="replace",
                **_popen_flags(),
            )
        except (FileNotFoundError, OSError) as e:
            return RunArtifact(
                stop="cli_error", rounds=0,
                final_content=f"CLI 不可用：{self.argv[0]}（{e}）",
                prompt_tokens=None, completion_tokens=None, changed_files=[],
            )

        def _read_stdout() -> None:
            try:
                for raw in proc.stdout:
                    q.put(raw.rstrip("\n"))
            finally:
                q.put(None)

        def _drain_stderr() -> None:
            while True:
                chunk = proc.stderr.read(256)
                if not chunk:
                    break
                stderr_parts.append(chunk)
                total = sum(len(c) for c in stderr_parts)
                if total > 2048:
                    combined = "".join(stderr_parts)[-2048:]
                    stderr_parts.clear()
                    stderr_parts.append(combined)

        try:
            proc.stdin.write(prompt)
            proc.stdin.close()
        except BrokenPipeError:
            pass

        threading.Thread(target=_read_stdout, daemon=True).start()
        threading.Thread(target=_drain_stderr, daemon=True).start()

        started = time.monotonic()
        stop = "completed"
        final_content: str | None = None

        while True:
            elapsed = time.monotonic() - started
            if elapsed >= _timeout:
                kill_tree(proc)
                stop, final_content = "timeout", f"总超时（{_timeout}s）"
                break
            wait = min(_stall, _timeout - elapsed)
            try:
                line = q.get(timeout=wait)
            except queue.Empty:
                kill_tree(proc)
                stop, final_content = "timeout", f"无输出超时（{_stall}s）"
                break
            if line is None:
                break
            parser.feed(line)
            if parser.terminal:
                kill_tree(proc)
                break

        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            kill_tree(proc)

        if stop == "completed":
            stderr_tail = "".join(stderr_parts)[-400:]
            if proc.returncode != 0:
                stop = "cli_error"
                final_content = parser.error or f"CLI 退出码 {proc.returncode}：{stderr_tail}"
            else:
                final_content = parser.text

        p_tok = c_tok = None
        if parser.usage != (None, None):
            p_tok, c_tok = parser.usage

        return RunArtifact(
            stop=stop, rounds=0,
            final_content=final_content,
            prompt_tokens=p_tok, completion_tokens=c_tok,
            changed_files=ws.changed_files(),
        )
