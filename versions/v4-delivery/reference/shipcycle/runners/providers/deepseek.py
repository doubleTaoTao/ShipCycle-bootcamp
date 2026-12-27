"""DeepSeek via the OpenAI-compatible Chat Completions API.

Verified against api-docs.deepseek.com (Dec 2026): base_url https://api.deepseek.com,
models deepseek-flash / deepseek-v4-pro, thinking is ON by default, so we pass
thinking.type explicitly. With thinking enabled, multi-turn tool calls must send
reasoning_content back; raw_message keeps it for that case.
"""
import time

from openai import OpenAI, OpenAIError

from shipcycle.config import Settings
from shipcycle.runners.providers.base import ModelResponse, ProviderError, ToolCallReq


class DeepSeekProvider:
    name = "deepseek"

    def __init__(self, settings: Settings):
        if not settings.deepseek_api_key:
            raise ProviderError("DEEPSEEK_API_KEY 未配置：请在 .env 中填写")
        self.model = settings.deepseek_model
        self.thinking = settings.deepseek_thinking
        self.client = OpenAI(api_key=settings.deepseek_api_key,
                             base_url=settings.deepseek_base_url, timeout=60.0)

    def complete(self, messages, tools=None, json_mode=False) -> ModelResponse:
        kwargs: dict = {"model": self.model, "messages": messages,
                        "extra_body": {"thinking": {"type": self.thinking}}}
        if tools:
            kwargs["tools"] = tools
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        t0 = time.monotonic()
        try:
            resp = self.client.chat.completions.create(**kwargs)
        except OpenAIError as e:
            raise ProviderError(f"DeepSeek 调用失败：{e}") from e
        latency = int((time.monotonic() - t0) * 1000)
        msg = resp.choices[0].message
        calls = [ToolCallReq(id=tc.id, name=tc.function.name, arguments=tc.function.arguments or "")
                 for tc in (msg.tool_calls or [])]
        usage = resp.usage
        return ModelResponse(
            content=msg.content,
            tool_calls=calls,
            prompt_tokens=getattr(usage, "prompt_tokens", None) if usage else None,
            completion_tokens=getattr(usage, "completion_tokens", None) if usage else None,
            latency_ms=latency,
            raw_message=msg.model_dump(exclude_none=True),
        )
