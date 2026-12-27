import json

from shipcycle.domain.spec import blocking_issues, build_messages, validate_step

ANALYZE = {
    "user_story": "作为客服专员，我希望发起退款时校验金额不超过可退余额，以便避免超额退款造成资损。",
    "acceptance_criteria": [
        "【正常】未超额：假如可退余额为 100 元，当客服发起 60 元退款，那么返回 200 且可退余额变为 40 元",
        "【边界】恰好退完：假如可退余额为 40 元，当发起 40 元退款，那么返回 200 且可退余额变为 0",
        "【异常】超额退款：假如可退余额为 40 元，当发起 41 元退款，那么返回 422，错误码 REFUND_AMOUNT_EXCEEDED",
    ],
    "open_questions": [],
    "citations": [1],
}
DESIGN = {
    "contract": {
        "method": "POST", "path": "/api/v1/refunds", "summary": "发起退款",
        "request": {"path_params": [], "query_params": [],
                    "body": [{"name": "order_id", "type": "string", "required": True, "description": "订单号"}]},
        "response": {"status": 201,
                     "body": [{"name": "refund_id", "type": "string", "required": True, "description": "退款单号"}]},
        "errors": [{"code": "REFUND_AMOUNT_EXCEEDED", "http_status": 422, "when": "超过可退余额"}],
    },
    "tasks": ["[后端] 校验函数（domain；预估 2h）", "[后端] 接入接口（router；预估 2h）",
              "[测试] 三类用例（pytest；预估 2h）"],
    "citations": [1],
}
REVIEW = {"verdict": "approve", "summary": "符合规范", "issues": [], "citations": [1]}


def _gate(step, payload, n=2):
    return validate_step(step, json.dumps(payload, ensure_ascii=False), n)


def test_valid_outputs_pass():
    for step, payload in (("analyze", ANALYZE), ("design", DESIGN), ("review", REVIEW)):
        g = _gate(step, payload)
        assert g.passed is True and g.errors == [] and g.output


def test_non_json_and_missing_citations_fail():
    assert validate_step("analyze", "not json", 2).passed is False
    bad = dict(ANALYZE, citations=[])
    g = _gate("analyze", bad)
    assert g.passed is False and any("citations" in e["loc"] for e in g.errors)


def test_citation_out_of_range_fails():
    g = _gate("design", dict(DESIGN, citations=[3]), n=2)
    assert g.passed is False and any("超出证据范围" in e["msg"] for e in g.errors)


def test_analyze_requires_three_ac_categories():
    bad = dict(ANALYZE, acceptance_criteria=ANALYZE["acceptance_criteria"][:1] * 3)
    g = _gate("analyze", bad)
    assert g.passed is False


def test_design_rejects_bad_error_code_and_bad_task():
    bad = json.loads(json.dumps(DESIGN))
    bad["contract"]["errors"][0]["code"] = "refundExceeded"
    assert _gate("design", bad).passed is False
    bad2 = json.loads(json.dumps(DESIGN))
    bad2["tasks"][0] = "写校验函数"
    assert _gate("design", bad2).passed is False


def test_review_blocking_verdict_fails_gate_and_is_detected():
    blocked = {"verdict": "changes_requested", "summary": "缺幂等要求",
               "issues": [{"severity": "blocker", "area": "幂等", "description": "未要求 Idempotency-Key",
                           "evidence_refs": [1], "suggestion": "补充幂等约束"}], "citations": [1]}
    g = _gate("review", blocked)
    assert g.passed is False and "评审未通过" in g.errors[0]["msg"]
    assert blocking_issues(g.output) and blocking_issues(REVIEW) == []
    inconsistent = dict(REVIEW, issues=blocked["issues"])
    assert _gate("review", inconsistent).passed is False


def test_build_query_truncates_long_requirement_to_500_chars():
    from shipcycle.domain.spec import build_query
    req = {"title": "退款" * 100, "raw_text": "很长的描述" * 1000,
           "user_story": "作为" + "很长" * 500, "acceptance_criteria": ["【正常】" + "标准" * 200] * 5}
    outputs = {"analyze": {"user_story": req["user_story"], "acceptance_criteria": req["acceptance_criteria"]},
               "design": {"tasks": ["[后端] " + "任务" * 100] * 5}}
    for step in ("analyze", "design", "review"):
        q = build_query(step, req, outputs)
        assert 0 < len(q) <= 500


def test_review_minor_issue_without_evidence_refs_passes():
    payload = {"verdict": "approve", "summary": "符合规范，只有命名建议", "citations": [1],
               "issues": [{"severity": "minor", "area": "命名", "description": "建议统一命名", "evidence_refs": []}]}
    g = _gate("review", payload)
    assert g.passed is True and g.errors == [] and g.output["issues"][0]["evidence_refs"] == []


def test_review_issue_evidence_refs_out_of_range_fails():
    payload = {"verdict": "approve", "summary": "符合规范", "citations": [1],
               "issues": [{"severity": "major", "area": "幂等", "description": "缺少幂等键", "evidence_refs": [9]}]}
    g = _gate("review", payload)
    assert g.passed is False and any(e["loc"] == ["issues", 0, "evidence_refs", 0] for e in g.errors)


def test_assemble_spec_merges_and_renumbers_overlapping_evidence():
    from shipcycle.domain.spec import assemble_spec

    def ev(cid):
        return {"ref": 1, "chunk_id": cid, "document_id": f"doc_{cid}", "slug": cid, "title": cid.upper(),
                "version": "1", "doc_type": "other", "min_role": "viewer", "heading_path": f"标题 {cid}",
                "line_start": 1, "line_end": 2, "seq": 1, "score": 0.5, "content": f"内容 {cid}"}

    analyze = {"user_story": "故事", "acceptance_criteria": ["【正常】…"], "citations": [2]}
    design = {"contract": {}, "tasks": ["[后端] t（x；预估 1h）"], "citations": [1, 2]}
    review = {"verdict": "approve", "summary": "好", "citations": [2],
              "issues": [{"severity": "minor", "area": "命名", "description": "d", "evidence_refs": [1],
                          "suggestion": ""}]}
    content, merged = assemble_spec(analyze, design, review,
                                    [ev("a"), ev("b")], [ev("b"), ev("c")], [ev("c"), ev("d")])
    assert [c["chunk_id"] for c in merged] == ["a", "b", "c", "d"]
    assert [c["ref"] for c in merged] == [1, 2, 3, 4]
    assert content["citations"] == {"analyze": [2], "design": [2, 3], "review": [4]}
    assert content["review"]["issues"][0]["evidence_refs"] == [3]


def test_review_rereview_message_lists_previous_blockers_and_scope_rule():
    prev = [{"severity": "blocker", "area": "幂等", "description": "未要求 Idempotency-Key",
             "evidence_refs": [1], "suggestion": "补充幂等约束"}]
    req = {"title": "退款校验", "raw_text": "退款不能超额"}
    outputs = {"analyze": ANALYZE, "design": DESIGN}
    ev = [{"ref": 1, "title": "退款业务规则", "heading_path": "规则", "content": "x", "version": "1",
           "line_start": 1, "line_end": 2}]
    first = build_messages("review", req, outputs, ev, None)[1]["content"]
    assert "上一轮阻断问题" not in first
    again = build_messages("review", req, outputs, ev, None, previous_blockers=prev)[1]["content"]
    assert "## 上一轮阻断问题" in again and "幂等：未要求 Idempotency-Key" in again
    assert "只有本轮设计修改新引入" in again
    design_msg = build_messages("design", req, outputs, ev, "fb", previous_blockers=prev)[1]["content"]
    assert "上一轮阻断问题" not in design_msg
