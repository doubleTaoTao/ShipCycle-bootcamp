"""Scripted provider for offline acceptance tests. Never used in normal runs."""
import json

from shipcycle.runners.providers.base import ModelResponse

DEFAULT_CLARIFICATION = {
    "user_story": "作为客服专员，我希望发起退款时系统自动校验金额不超过订单可退余额，以便避免超额退款造成资损。",
    "acceptance_criteria": [
        "【正常】金额未超限：假如订单实付 100 元且未退款，当客服发起 60 元退款，那么返回 200 且可退余额变为 40 元",
        "【边界】恰好退完：假如订单可退余额为 40 元，当客服发起 40 元退款，那么返回 200 且可退余额变为 0",
        "【异常】超额退款：假如订单可退余额为 40 元，当客服发起 41 元退款，"
        "那么返回 422，错误码 REFUND_AMOUNT_EXCEEDED，余额不变",
    ],
    "tasks": [
        "[后端] 新增 validate_refund_amount 校验函数（领域函数；预估 2h）",
        "[后端] 退款接口接入校验并返回统一错误码（接口变更；预估 2h）",
        "[测试] 补充正常、边界、异常三类单元测试（pytest 用例；预估 2h）",
    ],
}


class FakeProvider:
    name = "fake"
    model = "fake-1"

    def __init__(self, script: list[ModelResponse] | None = None):
        self.script = list(script or [])
        self.calls: list[list[dict]] = []

    def complete(self, messages, tools=None, json_mode=False) -> ModelResponse:
        self.calls.append(messages)
        if self.script:
            return self.script.pop(0)
        if json_mode:  # default clarify answer
            return ModelResponse(content=json.dumps(DEFAULT_CLARIFICATION, ensure_ascii=False),
                                 prompt_tokens=120, completion_tokens=80, latency_ms=5)
        return ModelResponse(content="好的，已处理。", prompt_tokens=40, completion_tokens=10, latency_ms=5)
