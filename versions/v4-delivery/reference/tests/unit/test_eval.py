from shipcycle.knowledge.eval import evaluate_questions
from shipcycle.knowledge.service import ingest_document
from shipcycle.store.db import new_session
from shipcycle.store.tables_core import Project, User

QUESTIONS = [
    {"id": "a", "question": "退款超额返回什么错误码", "as_login": "daniel",
     "gold": [{"doc": "refund-rules", "heading": "退款金额"}]},
    {"id": "b", "question": "跨境结算汇率锁定规则", "as_login": "daniel", "expect_gap": True},
    {"id": "c", "question": "对账密钥轮换周期", "as_login": "daniel", "expect_gap": True,
     "forbidden_docs": ["settlement-secrets"]},
    {"id": "d", "question": "对账密钥轮换周期", "as_login": "oliver",
     "gold": [{"doc": "settlement-secrets", "heading": "密钥轮换"}]},
    {"id": "e", "question": "退款接口分页参数", "as_login": "guest", "expect_denied": True},
]


def test_evaluate_questions_metrics(db):
    s = new_session()
    pay, daniel = s.get(Project, "prj_pay"), s.get(User, "usr_daniel")
    ingest_document(
        s, project=pay, user=daniel, slug="refund-rules", title="退款规范", doc_type="other", version="1",
        content="# 退款规范\n\n## 退款金额\n\n退款金额不能超过可退余额，超额返回 REFUND_AMOUNT_EXCEEDED 和 422。\n")
    ingest_document(
        s, project=pay, user=daniel, slug="settlement-secrets", title="密钥", doc_type="other", version="1",
        min_role="maintainer", content="# 密钥\n\n## 密钥轮换\n\n对账密钥每 90 天轮换一次。\n")
    metrics, results = evaluate_questions(s, project=pay, caller=daniel, questions=QUESTIONS)
    assert metrics["total"] == 5 and metrics["passed"] == 5
    assert metrics["leak_count"] == 0 and metrics["denied_correct"] == 1
    assert metrics["hit_at_k"] == 1.0 and metrics["gap_accuracy"] == 1.0
    by_id = {r["id"]: r for r in results}
    assert by_id["c"]["gap"] is True and by_id["c"]["hits"] == []
    assert by_id["d"]["hits"][0]["doc"] == "settlement-secrets"
    assert by_id["d"]["matched_gold"][0]["min_role"] == "maintainer"
    assert by_id["e"]["denied"] is True
