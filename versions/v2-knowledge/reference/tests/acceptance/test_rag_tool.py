import json

import pytest

from shipcycle.runners.providers.base import ModelResponse, ToolCallReq
from shipcycle.seed import seed_knowledge


@pytest.fixture(autouse=True)
def _corpus(db):
    seed_knowledge()


def _chat(api, script_provider, calls, login="daniel"):
    script_provider(*calls)
    u = api(login)
    ses = u.post("/sessions", {"project_key": "PAY"}).json()
    r = u.post(f"/sessions/{ses['id']}/messages", {"content": "退款超额返回什么错误码？"})
    assert r.status_code == 202, r.text
    run = r.json()["run"]
    detail = u.get(f"/sessions/{ses['id']}").json()
    return u, run, detail


def test_assistant_calls_rag_query_and_records_tool_call(api, script_provider):
    call = ToolCallReq("c1", "rag_query", json.dumps({"query": "退款金额超过可退余额返回什么错误码", "top_k": 3}))
    u, run, detail = _chat(api, script_provider, [
        ModelResponse(None, [call], prompt_tokens=50, completion_tokens=20),
        ModelResponse("退款超额返回 422 和 REFUND_AMOUNT_EXCEEDED [1]。", prompt_tokens=60, completion_tokens=25),
    ])
    assert run["state"] == "succeeded"
    tools = u.get(f"/runs/{run['number']}/tool-calls").json()
    assert len(tools) == 1 and tools[0]["name"] == "rag_query" and tools[0]["status"] == "ok"
    assert "证据" in detail["messages"][-1]["content"] or "REFUND_AMOUNT_EXCEEDED" in detail["messages"][-1]["content"]


def test_rag_query_reports_knowledge_gap(api, script_provider):
    call = ToolCallReq("c1", "rag_query", json.dumps({"query": "跨境结算的汇率锁定规则是什么"}))
    u, run, _ = _chat(api, script_provider, [
        ModelResponse(None, [call]),
        ModelResponse("知识库暂无相关资料。", prompt_tokens=10, completion_tokens=5),
    ])
    assert run["state"] == "succeeded"
    tools = u.get(f"/runs/{run['number']}/tool-calls").json()
    assert "知识缺口" in (tools[0]["result_summary"] or "")


def test_rag_query_respects_caller_role(api, script_provider):
    call = ToolCallReq("c1", "rag_query", json.dumps({"query": "对账密钥的轮换周期是多久？"}))
    u, run, _ = _chat(api, script_provider, [
        ModelResponse(None, [call]),
        ModelResponse("知识库暂无相关资料。", prompt_tokens=10, completion_tokens=5),
    ])
    assert run["state"] == "succeeded"
    tools = u.get(f"/runs/{run['number']}/tool-calls").json()
    summary = tools[0]["result_summary"] or ""
    assert "知识缺口" in summary and "settlement-secrets" not in summary and "对账与密钥管理 SOP" not in summary
    # a maintainer asking the same question does get the maintainer-only document
    call = ToolCallReq("c1", "rag_query", json.dumps({"query": "对账密钥的轮换周期是多久？"}))
    oliver, run2, _ = _chat(api, script_provider, [
        ModelResponse(None, [call]),
        ModelResponse("对账密钥每 90 天轮换一次 [1]。", prompt_tokens=10, completion_tokens=5),
    ], login="oliver")
    tools2 = oliver.get(f"/runs/{run2['number']}/tool-calls").json()
    assert "对账与密钥管理 SOP" in (tools2[0]["result_summary"] or "")
