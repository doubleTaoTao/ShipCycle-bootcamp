"""Hook points around every tool call.

pre_tool  : decide whether the call may run (parse args, known tool, required keys, command whitelist).
post_tool : shape what goes back into model context and what gets recorded.
"""
import json
from dataclasses import dataclass

from shipcycle.harness.tools import ToolSpec
from shipcycle.runners.providers.base import ToolCallReq
from shipcycle.runners.workspace import Workspace

RESULT_LIMIT = 6000  # chars sent back to the model per tool result


@dataclass
class PreToolDecision:
    allowed: bool
    args: dict
    reason: str = ""


@dataclass
class ToolRecord:
    name: str
    args: dict
    allowed: bool
    status: str  # ok | error | denied
    result_summary: str
    duration_ms: int


def pre_tool(call: ToolCallReq, tools: dict[str, ToolSpec]) -> PreToolDecision:
    spec = tools.get(call.name)
    if spec is None:
        return PreToolDecision(False, {}, f"未知工具：{call.name}")
    try:
        args = json.loads(call.arguments or "{}")
    except json.JSONDecodeError as e:
        return PreToolDecision(False, {}, f"参数不是合法 JSON：{e.msg}")
    if not isinstance(args, dict):
        return PreToolDecision(False, {}, "参数必须是 JSON 对象")
    missing = [k for k in spec.parameters.get("required", []) if k not in args]
    if missing:
        return PreToolDecision(False, args, f"缺少参数：{', '.join(missing)}")
    path = args.get("path")
    if path is not None:
        parts = str(path).replace("\\", "/").split("/")
        if not isinstance(path, str) or path.startswith(("/", "\\")) or ".." in parts:
            return PreToolDecision(False, args, f"路径越界：{path}")
    if call.name == "run_command":
        argv = args.get("argv")
        if not isinstance(argv, list) or not all(isinstance(x, str) for x in argv):
            return PreToolDecision(False, args, "argv 必须是字符串数组")
        if not Workspace.is_allowed(argv):
            return PreToolDecision(False, args, f"命令不在白名单：{' '.join(argv)}")
    return PreToolDecision(True, args)


def post_tool(call: ToolCallReq, decision: PreToolDecision, result: str | None,
              error: str | None, duration_ms: int) -> tuple[str, ToolRecord]:
    """Return (text for the model, record for storage)."""
    if not decision.allowed:
        text, status = f"DENIED: {decision.reason}", "denied"
    elif error is not None:
        text, status = f"ERROR: {error}", "error"
    else:
        text, status = result or "", "ok"
    if len(text) > RESULT_LIMIT:
        text = text[:RESULT_LIMIT] + f"\n...[truncated {len(text) - RESULT_LIMIT} chars]"
    summary = text.splitlines()[0][:200] if text else ""
    rec = ToolRecord(call.name, decision.args, decision.allowed, status, summary, duration_ms)
    return text, rec
