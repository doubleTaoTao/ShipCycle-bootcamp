DEFAULT_DOC = ("# 退款规范\n\n## 退款金额\n\n"
               "退款金额不能超过可退余额，超额返回 REFUND_AMOUNT_EXCEEDED 和 422。\n")


def _upload(u, slug="refund-rules", title="退款规范", content=DEFAULT_DOC, **kw):
    body = {"slug": slug, "title": title, "doc_type": "other", "version": "2026.11", "content": content, **kw}
    return u.post("/projects/PAY/knowledge/documents", body)


def test_upload_chunks_and_search_citation_locates_source(api):
    u = api("daniel")
    r = _upload(u)
    assert r.status_code == 201, r.text
    doc = r.json()
    assert doc["chunk_count"] >= 1 and doc["embedding_model"] == "fake-hash-1024"
    assert doc["chunks"][0]["heading_path"] == "退款规范 > 退款金额" and doc["chunks"][0]["line_start"] == 5
    res = u.post("/projects/PAY/knowledge/search", {"query": "退款金额超过可退余额返回什么错误码"}).json()
    assert res["gap"] is False
    hit = res["results"][0]
    assert hit["document"]["slug"] == "refund-rules" and hit["heading_path"] == "退款规范 > 退款金额"
    assert hit["line_start"] <= hit["line_end"] and "REFUND_AMOUNT_EXCEEDED" in hit["content"]
    # the cited chunk can be fetched from the document detail
    detail = u.get(f"/knowledge/documents/{hit['document']['id']}").json()
    assert any(c["id"] == hit["chunk_id"] and c["line_start"] == hit["line_start"] for c in detail["chunks"])
    proj = u.get("/projects/PAY").json()
    assert proj["documents"] == 1 and proj["specs"] == 0


def test_permissions_filter_documents_and_search(api):
    daniel, oliver, guest = api("daniel"), api("oliver"), api("guest")
    assert _upload(daniel, slug="settlement-secrets", min_role="maintainer",
                   content="# 密钥\n\n对账密钥每 90 天轮换一次。\n").status_code == 201
    assert "settlement-secrets" not in [d["slug"] for d in daniel.get("/projects/PAY/knowledge/documents").json()]
    assert "settlement-secrets" in [d["slug"] for d in oliver.get("/projects/PAY/knowledge/documents").json()]
    assert daniel.post("/projects/PAY/knowledge/search", {"query": "对账密钥轮换周期"}).json()["gap"] is True
    assert oliver.post("/projects/PAY/knowledge/search", {"query": "对账密钥轮换周期"}).json()["gap"] is False
    assert guest.get("/projects/PAY/knowledge/documents").status_code == 403
    doc = oliver.get("/projects/PAY/knowledge/documents").json()[0]
    assert daniel.get(f"/knowledge/documents/{doc['id']}").status_code == 403
    assert daniel.put(f"/knowledge/documents/{doc['id']}",
                      {"content": "# 密钥\n\n被改过的内容。\n"}).status_code == 403


def test_cross_project_and_status_filters(api):
    henry, daniel = api("henry"), api("daniel")
    # MALL doc is invisible from PAY even for Henry
    r = henry.post("/projects/MALL/knowledge/documents",
                   {"slug": "mall-spec", "title": "商城规范", "doc_type": "api_spec", "version": "1",
                    "content": "# 商城\n\n商品 SKU 编码为 SKU- 前缀加 12 位数字。\n"})
    assert r.status_code == 201
    assert henry.post("/projects/PAY/knowledge/search", {"query": "商品 SKU 编码规则"}).json()["gap"] is True
    # draft / deprecated never returned
    for slug, status in (("draft-doc", "draft"), ("old-doc", "deprecated")):
        assert _upload(daniel, slug=slug, status=status,
                       content="# 退款\n\n退款超额返回 REFUND_AMOUNT_EXCEEDED 和 422。\n").status_code == 201
    assert _upload(daniel, slug="active-doc",
                   content="# 退款\n\n退款超额返回 REFUND_AMOUNT_EXCEEDED 和 422。\n").status_code == 201
    res = daniel.post("/projects/PAY/knowledge/search", {"query": "退款超额返回什么错误码"}).json()
    assert {h["document"]["slug"] for h in res["results"]} == {"active-doc"}


def test_update_metadata_and_delete_require_roles(api):
    daniel, oliver = api("daniel"), api("oliver")
    doc = _upload(daniel, slug="tmp-doc").json()
    assert daniel.patch(f"/knowledge/documents/{doc['id']}", {"status": "deprecated"}).status_code == 403
    assert oliver.patch(f"/knowledge/documents/{doc['id']}", {"status": "deprecated"}).status_code == 200
    assert daniel.post("/projects/PAY/knowledge/search", {"query": "退款金额超过可退余额"}).json()["gap"] is True
    assert daniel.put(f"/knowledge/documents/{doc['id']}",
                      {"content": "# 新\n\n## 规则\n\n新的退款规则文本。\n"}).status_code == 200
    assert daniel.delete(f"/knowledge/documents/{doc['id']}").status_code == 403
    assert oliver.delete(f"/knowledge/documents/{doc['id']}").status_code == 204


def test_owner_only_documents_cannot_be_modified_by_maintainer(api):
    henry, oliver = api("henry"), api("oliver")
    r = henry.post("/projects/PAY/knowledge/documents",
                   {"slug": "owner-only", "title": "仅 owner", "doc_type": "other", "version": "1",
                    "min_role": "owner", "content": "# 规则\n\n仅 owner 可见的规则。\n"})
    assert r.status_code == 201
    doc_id = r.json()["id"]
    assert oliver.patch(f"/knowledge/documents/{doc_id}", {"status": "deprecated"}).status_code == 403
    assert oliver.delete(f"/knowledge/documents/{doc_id}").status_code == 403
    assert henry.patch(f"/knowledge/documents/{doc_id}", {"status": "deprecated"}).status_code == 200


def test_validation_errors_use_uniform_error_shape(api):
    u = api("daniel")
    r = u.post("/projects/PAY/knowledge/search", {"query": "退" * 501})
    assert r.status_code == 422
    body = r.json()
    assert body["error"]["code"] == "VALIDATION_ERROR" and body["error"]["message"]
