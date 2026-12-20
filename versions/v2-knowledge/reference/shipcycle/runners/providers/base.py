"""Provider protocol: one chat-completion call, normalised."""
from dataclasses import dataclass, field
from typing import Protocol


@dataclass
class ToolCallReq:
    id: str
    name: str
    arguments: str  # raw JSON text from the model; may be invalid, harness validates it


@dataclass
class ModelResponse:
    content: str | None
    tool_calls: list[ToolCallReq] = field(default_factory=list)
    prompt_tokens: int | None = None  # None = provider did not report it
    completion_tokens: int | None = None
    latency_ms: int = 0
    raw_message: dict | None = None  # assistant message to append back into history


class ProviderError(RuntimeError):
    pass


class Provider(Protocol):
    name: str
    model: str

    def complete(self, messages: list[dict], tools: list[dict] | None = None,
                 json_mode: bool = False) -> ModelResponse: ...
