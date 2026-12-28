"""CliExecutor: drives external CLI tools (dsh, codex) as Runner implementations."""
from __future__ import annotations

import json
import os
import queue
import re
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
_CLI_ENV_KEYS = (
    "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY",
    "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE",
    "APPDATA", "LOCALAPPDATA", "SYSTEMDRIVE", "PROGRAMDATA", "PROGRAMFILES",
    "PROGRAMFILES(X86)", "PROGRAMW6432", "HOMEDRIVE", "HOMEPATH", "USERNAME",
)


# ── stream parsers ────────────────────────────────────────────────────────────

def _event(line: str) -> dict:
    try:
        value = json.loads(line)
    except ValueError:
        return {}
    return value if isinstance(value, dict) else {}


class CodexStreamParser:
    """Parse Codex 0.167.0 JSON event lines."""

    def __init__(self) -> None:
        self.text: str | None = None
        self.usage: tuple[int | None, int | None] = (None, None)
        self.terminal: bool = False
        self.error: str | None = None

    def feed(self, line: str) -> None:
        e = _event(line)
        t = e.get("type", "")
        if t == "item.completed":
            item = e.get("item")
            if isinstance(item, dict) and item.get("type") == "agent_message":
                self.text = item.get("text")
        elif t == "turn.completed":
            self.terminal = True
            self.error = None  # transient reconnect errors can precede success
            u = e.get("usage")
            if isinstance(u, dict):
                self.usage = (u.get("input_tokens"), u.get("output_tokens"))
        elif t == "turn.failed":
            self.terminal = True
            error = e.get("error")
            self.error = (error.get("message") if isinstance(error, dict) else error) or "turn.failed"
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
        e = _event(line)
        t = e.get("type", "")
        if t == "text":
            self.text = e.get("text")
        elif t == "status":
            if e.get("phase") == "step_end":
                u = e.get("usage")
                if isinstance(u, dict):
                    self._in += u.get("inputTokens") or 0
                    self._out += u.get("outputTokens") or 0
                    self._has_usage = True
        elif t == "final":
            self.terminal = True
            reason = e["reason"] if isinstance(e.get("reason"), dict) else {}
            if reason.get("kind") == "completed":
                self.error = None
                self.text = e.get("text") or self.text
            else:
                error = reason.get("error")
                if isinstance(error, dict):
                    self.error = " ".join(str(error[k]) for k in ("code", "message") if error.get(k))
                self.error = self.error or reason.get("kind") or "final error"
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
    for key in _CLI_ENV_KEYS:
        if key in os.environ:
            env[key] = os.environ[key]

    ws_root = Path(workspaces_dir).resolve()

    if name == "cli-dsh":
        home = ws_root / run_id / "home" / "dsh"
        home.mkdir(parents=True, exist_ok=True)
        env["DSH_HOME"] = str(home)
        if settings.deepseek_api_key:
            env["DEEPSEEK_API_KEY"] = settings.deepseek_api_key
        # dsh speaks Messages, unlike the platform's Chat Completions client.
        # Passing https://api.deepseek.com here produces a 404 on /v1/messages.
        if settings.cli_dsh_base_url:
            env["DEEPSEEK_BASE_URL"] = settings.cli_dsh_base_url
    elif name == "cli-codex":
        if settings.cli_codex_api_key:
            home = ws_root / run_id / "home" / "codex"
            home.mkdir(parents=True, exist_ok=True)
            env["CODEX_HOME"] = str(home)
            env["OPENAI_API_KEY"] = settings.cli_codex_api_key
            env["CODEX_API_KEY"] = settings.cli_codex_api_key
        else:
            # Keep the worker account's login, model and provider together. When
            # CODEX_HOME is unset the CLI selects its normal user directory.
            for k in ("CODEX_HOME", "OPENAI_BASE_URL", "OPENAI_API_KEY", "CODEX_API_KEY"):
                if k in os.environ:
                    env[k] = os.environ[k]
    return env


# ── executor ──────────────────────────────────────────────────────────────────

def _diagnostic(name: str, returncode: int | None, error: str | None, stderr: str) -> str:
    """Only expose known failure categories. CLI output may contain prompts and credentials."""
    raw = f"{error or ''}\n{stderr}".lower()
    prefix = f"CLI 退出码 {returncode}" if returncode else "CLI 报告执行失败"
    if "systemdrive" in raw:
        return f"{prefix}：Windows 沙箱缺少 SystemDrive"
    if "missing environment variable" in raw and "openai_api_key" in raw:
        return f"{prefix}：请检查 worker 环境中的 OPENAI_API_KEY"
    if "not logged in" in raw or "codex login" in raw:
        return f"{prefix}：请在 worker 账户执行 codex login 或配置 CLI_CODEX_API_KEY"
    status = re.search(r"\b(?:http[_ :]+|status[ :]+)([45]\d\d)\b", raw)
    if status:
        prefix += f"（HTTP_{status[1]}）"
    if "missing_credential" in raw or "api key" in raw or (status and status[1] in {"401", "403"}):
        key = "DEEPSEEK_API_KEY" if name == "cli-dsh" else "Codex 登录或 CLI_CODEX_API_KEY"
        return f"{prefix}：请检查 {key}"
    if name == "cli-dsh" and status and status[1] == "404":
        return f"{prefix}：请检查 CLI_DSH_BASE_URL 是否支持 Messages 接口"
    if "transport" in raw or "fetch failed" in raw or "connection" in raw:
        return f"{prefix}：请检查 worker 网络、代理和服务地址"
    return f"{prefix}：请检查 worker 的 CLI 版本、登录和服务配置"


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
        stderr_tail = ""

        try:
            proc = subprocess.Popen(
                self.argv,
                cwd=str(ws.root),
                env=self._build_env(ws),
                stdin=PIPE, stdout=PIPE, stderr=PIPE,
                text=True, encoding="utf-8", errors="replace",
                **_popen_flags(),
            )
        except OSError as e:
            return RunArtifact(
                stop="cli_error", rounds=0,
                final_content=f"CLI 不可用：{Path(self.argv[0]).name}（{type(e).__name__}，请检查 worker 路径）",
                prompt_tokens=None, completion_tokens=None, changed_files=[],
            )

        def _read_stdout() -> None:
            try:
                for raw in proc.stdout:
                    q.put(raw.rstrip("\n"))
            finally:
                q.put(None)

        def _drain_stderr() -> None:
            nonlocal stderr_tail
            while chunk := proc.stderr.read(512):
                stderr_tail = (stderr_tail + chunk)[-2048:]

        def _write_stdin() -> None:
            try:
                with proc.stdin:
                    proc.stdin.write(prompt)
            except OSError:
                # Windows also reports early process exit as EINVAL on a pipe.
                pass

        # A CLI can start successfully yet stop reading stdin. Writing on the
        # main thread would bypass both total and stall timeouts on Windows.
        started = time.monotonic()
        readers = [threading.Thread(target=target, daemon=True)
                   for target in (_read_stdout, _drain_stderr, _write_stdin)]
        for thread in readers:
            thread.start()
        stop = "completed"
        final_content: str | None = None
        last_output = started
        check_at = started + 2

        while True:
            now = time.monotonic()
            if now >= started + _timeout:
                kill_tree(proc)
                stop, final_content = "timeout", f"总超时（{_timeout}s）"
                break
            if now >= last_output + _stall:
                kill_tree(proc)
                stop, final_content = "timeout", f"无输出超时（{_stall}s）"
                break
            deadline = min(started + _timeout, last_output + _stall)
            if ctx.cancelled:
                if now >= check_at:
                    try:
                        cancelled = ctx.cancelled()
                    except Exception:
                        kill_tree(proc)
                        raise
                    if cancelled:
                        kill_tree(proc)
                        stop = "cancelled"
                        break
                    check_at = now + 2
                deadline = min(deadline, check_at)
            try:
                line = q.get(timeout=max(0, deadline - time.monotonic()))
            except queue.Empty:
                continue
            if line is None:
                break
            last_output = time.monotonic()
            parser.feed(line)
            if parser.terminal:
                # The terminal event is an application result. Let the CLI
                # flush/exit normally so Windows does not turn success into
                # a killed-process error. The wait below still bounds cleanup.
                break

        forced_cleanup = False
        try:
            proc.wait(timeout=max(0, min(5, started + _timeout - time.monotonic())))
        except subprocess.TimeoutExpired:
            if proc.poll() is None:
                # Codex may delay shutdown after turn.completed (e.g. MCP
                # cleanup). Only ignore an exit code caused by our own kill.
                kill_tree(proc)
                forced_cleanup = parser.terminal and proc.returncode is not None
            if stop == "completed" and not forced_cleanup and proc.returncode is None:
                stop, final_content = "timeout", "CLI 退出超时"

        for thread in readers:
            thread.join(timeout=0.5)

        if stop == "completed":
            if parser.error or (proc.returncode != 0 and not forced_cleanup):
                stop = "cli_error"
                final_content = _diagnostic(
                    self.name, proc.returncode, parser.error, stderr_tail,
                )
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
