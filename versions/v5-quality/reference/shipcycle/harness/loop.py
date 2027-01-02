"""Tool-calling loop (Harness layer).

model -> (pre_tool -> execute -> post_tool)* -> model ... until a stop condition:
  completed  : model answered without tool calls  (normal)
  max_rounds : round budget exhausted
  max_tokens : token budget exhausted (only counted when the provider reports usage)
  timeout    : wall-clock budget exhausted
Persistence is not done here: the caller passes a Recorder.
"""
import time
from dataclasses import dataclass
from typing import Protocol

from shipcycle.harness.hooks import ToolRecord, post_tool, pre_tool
from shipcycle.harness.tools import ToolSpec
from shipcycle.runners.providers.base import ModelResponse, Provider
from shipcycle.runners.workspace import Workspace


@dataclass
class Limits:
    max_rounds: int = 8
    max_tokens: int = 40000
    timeout_s: int = 180


@dataclass
class HarnessResult:
    stop: str  # completed | max_rounds | max_tokens | timeout
    rounds: int
    final_content: str | None
    prompt_tokens: int | None
    completion_tokens: int | None


class Recorder(Protocol):
    def model_call(self, round_no: int, resp: ModelResponse, error: str | None = None) -> None: ...
    def tool_call(self, round_no: int, rec: ToolRecord) -> None: ...


def _add(total: int | None, v: int | None) -> int | None:
    if v is None:
        return total
    return (total or 0) + v


def _assistant_message(resp: ModelResponse) -> dict:
    if resp.raw_message:
        return resp.raw_message
    msg: dict = {"role": "assistant", "content": resp.content or ""}
    if resp.tool_calls:
        msg["tool_calls"] = [{"id": c.id, "type": "function",
                              "function": {"name": c.name, "arguments": c.arguments}} for c in resp.tool_calls]
    return msg


def run_harness(provider: Provider, messages: list[dict], tools: dict[str, ToolSpec],
                workspace: Workspace, limits: Limits, recorder: Recorder) -> HarnessResult:
    started = time.monotonic()
    p_tok: int | None = None
    c_tok: int | None = None
    schemas = [t.schema() for t in tools.values()]
    content: str | None = None

    for round_no in range(1, limits.max_rounds + 1):
        if time.monotonic() - started > limits.timeout_s:
            return HarnessResult("timeout", round_no - 1, content, p_tok, c_tok)

        resp = provider.complete(messages, tools=schemas)
        recorder.model_call(round_no, resp)
        p_tok, c_tok = _add(p_tok, resp.prompt_tokens), _add(c_tok, resp.completion_tokens)
        content = resp.content
        messages.append(_assistant_message(resp))

        if not resp.tool_calls:
            return HarnessResult("completed", round_no, content, p_tok, c_tok)

        for call in resp.tool_calls:
            decision = pre_tool(call, tools)
            result = error = None
            t0 = time.monotonic()
            if decision.allowed:
                try:
                    result = tools[call.name].handler(workspace, decision.args)
                except Exception as e:  # noqa: BLE001 - tool failures go back to the model, not up the stack
                    error = str(e)
            text, rec = post_tool(call, decision, result, error, int((time.monotonic() - t0) * 1000))
            recorder.tool_call(round_no, rec)
            messages.append({"role": "tool", "tool_call_id": call.id, "content": text})

        if (p_tok or 0) + (c_tok or 0) >= limits.max_tokens:
            return HarnessResult("max_tokens", round_no, content, p_tok, c_tok)

    return HarnessResult("max_rounds", limits.max_rounds, content, p_tok, c_tok)
