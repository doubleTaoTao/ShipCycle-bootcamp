from sqlalchemy.dialects import postgresql

from shipcycle.knowledge.service import build_pg_select, ingest_document, retrieve_evidence, search_knowledge
from shipcycle.store.db import new_session
from shipcycle.store.tables_core import Project, User

DOC = ("# 退款规范\n\n## 退款金额\n\n退款金额不能超过可退余额，超额返回 REFUND_AMOUNT_EXCEEDED 和 422。\n\n"
       "## 幂等\n\n写操作必须携带 Idempotency-Key 请求头。\n")


def _ctx(login="daniel", project_id="prj_pay"):
    s = new_session()
    return s, s.get(Project, project_id), s.get(User, f"usr_{login}")


def _add(s, project, user, slug="refund-rules", content=DOC, **kw):
    return ingest_document(s, project=project, user=user, slug=slug, title="退款规范", doc_type="other",
                           version="2026.11", content=content, **kw)


def test_search_returns_citation_with_locator(db):
    s, project, user = _ctx()
    _add(s, project, user)
    res = search_knowledge(s, project=project, user=user, query="退款金额超过可退余额返回什么错误码")
    assert res["gap"] is False and res["embedding_model"] == "fake-hash-1024"
    top = res["results"][0]
    assert top["document"]["slug"] == "refund-rules" and top["document"]["min_role"] == "viewer"
    assert top["heading_path"] == "退款规范 > 退款金额"
    assert top["line_start"] <= top["line_end"] and "REFUND_AMOUNT_EXCEEDED" in top["content"]
    ev, gap_reason = retrieve_evidence(s, project=project, user=user, query="退款金额超过可退余额返回什么错误码")
    assert gap_reason is None and ev[0]["ref"] == 1 and ev[0]["chunk_id"] == top["chunk_id"]


def test_min_role_filter_blocks_developer(db):
    s, project, user = _ctx("daniel")
    _add(s, project, user, slug="settlement-secrets", content="# 密钥\n\n对账密钥每 90 天轮换一次。\n",
         min_role="maintainer")
    assert search_knowledge(s, project=project, user=user, query="对账密钥轮换周期")["gap"] is True
    _, _, oliver = _ctx("oliver")
    res = search_knowledge(s, project=project, user=oliver, query="对账密钥轮换周期")
    assert res["gap"] is False and res["results"][0]["document"]["slug"] == "settlement-secrets"


def test_cross_project_isolation_even_for_owner(db):
    s, pay, henry = _ctx("henry")
    mall = s.get(Project, "prj_mall")
    _add(s, mall, henry, slug="product-api-standards", content="# 商品\n\n商品 SKU 编码为 SKU- 前缀加 12 位数字。\n")
    assert search_knowledge(s, project=pay, user=henry, query="商品 SKU 编码规则")["gap"] is True
    res = search_knowledge(s, project=mall, user=henry, query="商品 SKU 编码规则")
    assert res["gap"] is False and res["results"][0]["document"]["slug"] == "product-api-standards"


def test_draft_and_deprecated_documents_are_not_searchable(db):
    s, project, user = _ctx()
    for slug, status in (("active-doc", "active"), ("draft-doc", "draft"), ("old-doc", "deprecated")):
        _add(s, project, user, slug=slug, status=status,
             content="# 退款\n\n退款超额返回 REFUND_AMOUNT_EXCEEDED 和 422。\n")
    res = search_knowledge(s, project=project, user=user, query="退款超额返回什么错误码")
    assert {r["document"]["slug"] for r in res["results"]} == {"active-doc"}


def test_gap_reasons(db):
    s, project, user = _ctx()
    res = search_knowledge(s, project=project, user=user, query="退款超额返回什么错误码")
    assert res["gap"] is True and "还没有可用" in res["gap_reason"]
    _add(s, project, user, content="# 物流\n\n运单状态包括 delivered 与 returned。\n")
    res = search_knowledge(s, project=project, user=user, query="跨境结算的汇率锁定规则是什么")
    assert res["gap"] is True and "低于阈值" in res["gap_reason"] and res["results"] == []


def test_pg_select_compiles_with_cosine_operator():
    sql = str(build_pg_select("prj_pay", ["viewer", "developer"], [0.1, 0.2], 5, 0.15)
              .compile(dialect=postgresql.dialect()))
    assert "<=>" in sql and "LIMIT" in sql and "min_role IN" in sql
