"""Runner abstraction: uniform interface over HarnessRunner and future CliExecutors."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Protocol

from shipcycle.harness.loop import HarnessResult, Limits, run_harness
from shipcycle.harness.tools import make_code_tools

if TYPE_CHECKING:
    from collections.abc import Callable

    from shipcycle.config import Settings
    from shipcycle.runners.providers.base import Provider
    from shipcycle.runners.workspace import Workspace

RUNNER_NAMES = ("harness", "cli-dsh", "cli-codex")


@dataclass
class CodeContext:
    task: str
    feedback: str | None
    recorder: object  # Recorder protocol
    cycle_seq: int
    cancelled: Callable[[], bool] | None = None


@dataclass
class RunArtifact:
    stop: str  # completed | max_rounds | max_tokens | timeout | cli_error | cancelled
    rounds: int
    final_content: str | None
    prompt_tokens: int | None
    completion_tokens: int | None
    changed_files: list[str] = field(default_factory=list)


class Runner(Protocol):
    name: str

    def run_code(self, ctx: CodeContext, ws: Workspace) -> RunArtifact: ...


CODE_SYSTEM = (
    "你是一名严谨的后端工程师，在一个 Python 仓库里完成受控的代码任务。\n"
    "规则：先用 list_files / read_file 了解代码；用 write_file 写入完整文件内容；"
    "可用 run_command 运行 ruff check 或 python -m pytest 自检；只改与任务相关的文件；"
    "完成后不再调用工具，用一两句话总结改动。"
)


class HarnessRunner:
    name = "harness"

    def __init__(self, provider: Provider, settings: Settings) -> None:
        self._provider = provider
        self._settings = settings

    def run_code(self, ctx: CodeContext, ws: Workspace) -> RunArtifact:
        tools = make_code_tools(self._settings.command_timeout_s)
        limits = Limits(
            self._settings.harness_max_rounds,
            self._settings.harness_max_tokens,
            self._settings.harness_timeout_s,
        )
        user_msg = ctx.task if ctx.feedback is None else f"{ctx.task}\n\n{ctx.feedback}"
        messages = [
            {"role": "system", "content": CODE_SYSTEM},
            {"role": "user", "content": user_msg},
        ]
        hr: HarnessResult = run_harness(
            self._provider, messages, tools, ws, limits, ctx.recorder
        )
        return RunArtifact(
            stop=hr.stop,
            rounds=hr.rounds,
            final_content=hr.final_content,
            prompt_tokens=hr.prompt_tokens,
            completion_tokens=hr.completion_tokens,
            changed_files=ws.changed_files(),
        )


def get_runner(
    name: str,
    provider: Provider | None,
    settings: Settings,
) -> Runner:
    if name == "harness":
        if provider is None:
            raise ValueError("harness runner requires a model provider")
        return HarnessRunner(provider, settings)
    if name in ("cli-dsh", "cli-codex"):
        import shlex
        import shutil
        from pathlib import Path

        from shipcycle.engine.cli_executor import (
            CLI_PROFILES,
            CliExecutor,
            CodexStreamParser,
            DshStreamParser,
        )
        if name == "cli-dsh":
            bin_cfg = settings.cli_dsh_bin
            parser_factory = DshStreamParser
        else:
            bin_cfg = settings.cli_codex_bin
            parser_factory = CodexStreamParser
        # dotenv removes outer quotes. Prefer the entire executable path before
        # tokenizing a command prefix such as python "path with spaces/cli.py".
        command = bin_cfg.strip()
        if Path(command).is_file():
            argv = [str(Path(command).resolve())]
        else:
            argv = shlex.split(command.replace("\\", "/")) or [""]
            # On Windows, CreateProcess doesn't search PATHEXT for .cmd wrappers.
            argv[0] = shutil.which(argv[0]) or argv[0]
        argv += CLI_PROFILES[name]
        return CliExecutor(
            name=name,
            argv=argv,
            timeout_s=settings.cli_timeout_s,
            stall_s=settings.cli_stall_s,
            env={},
            parser_factory=parser_factory,
            _settings=settings,
        )
    raise ValueError(
        f"未知执行器名称：'{name}'。有效值：{', '.join(RUNNER_NAMES)}"
    )
