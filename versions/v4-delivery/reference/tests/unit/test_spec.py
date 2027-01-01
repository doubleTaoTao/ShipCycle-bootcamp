import json

import pytest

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
        assert g.passed is True and g.reason == "passed" and g.errors == [] and g.output


@pytest.mark.parametrize(("verdict", "severity", "reason"), [
    ("approve", "major", "passed"),
    ("approve", "blocker", "inconsistent_review"),
    ("changes_requested", "major", "inconsistent_review"),
    ("changes_requested", "blocker", "blocked"),
])
def test_review_decision_matrix_preserves_original_findings(verdict, severity, reason):
    issue = {"severity": severity, "area": "范围", "description": "新增需求排除的前端任务",
             "evidence_refs": [1], "suggestion": "移除越界任务"}
    payload = dict(REVIEW, verdict=verdict, issues=[issue])
    g = _gate("review", payload)
    assert g.passed is (reason == "passed")
    assert g.output == payload
    assert g.reason == reason
    if reason == "inconsistent_review":
        assert "不一致" in g.errors[0]["msg"] and "存在 0 个阻断问题" not in g.errors[0]["msg"]


@pytest.mark.parametrize("verdict", ["approve", "changes_requested"])
@pytest.mark.parametrize("ref", [9, True, "1"])
def test_invalid_references_take_precedence_over_review_decision(verdict, ref):
    issue = {"severity": "blocker", "area": "存储", "description": "遗漏明确要求的失败记录写入",
             "evidence_refs": [ref]}
    g = _gate("review", dict(REVIEW, verdict=verdict, issues=[issue]))
    assert not g.passed and g.reason == "invalid_output"
    assert [e["loc"] for e in g.errors] == [["issues", 0, "evidence_refs", 0]]


def test_scope_is_shared_and_legacy_analysis_still_uses_original_request():
    req = {"title": "金额校验", "raw_text": "本次仅变更函数及其测试", "acceptance_criteria": ["超额拒绝"]}
    scope = {"in_scope": ["校验与单测"], "excluded": ["前端改造"], "upstream": ["事务与幂等"],
             "open_questions": ["失败记录由谁写入？"]}
    current = _gate("analyze", dict(ANALYZE, scope=scope))
    assert current.passed and current.output["scope"] == scope
    assert _gate("analyze", ANALYZE).output == ANALYZE
    for key in ("design", "review"):
        for analysis in (ANALYZE, current.output):
            outputs = {"analyze": analysis, "design": DESIGN}
            system, prompt = build_messages(key, req, outputs, [], None)
            assert "交付范围" in system["content"]
            assert req["raw_text"] in prompt["content"] and "超额拒绝" in prompt["content"]
            if analysis is current.output:
                assert all(values[0] in prompt["content"] for values in scope.values())


def test_explicit_persistence_requirement_can_still_block():
    req = {"raw_text": "本次必须新增失败记录写入"}
    outputs = {"analyze": ANALYZE, "design": DESIGN}
    _, prompt = build_messages("review", req, outputs, [], None)
    assert req["raw_text"] in prompt["content"]
    issue = {"severity": "blocker", "area": "存储", "description": "遗漏明确要求的失败记录写入",
             "evidence_refs": [1], "suggestion": "补充失败记录写入"}
    g = _gate("review", dict(REVIEW, verdict="changes_requested", issues=[issue]))
    assert not g.passed and g.reason == "blocked" and blocking_issues(g.output) == [issue]


def test_scope_questions_are_visible_at_confirmation_without_changing_legacy_specs():
    from shipcycle.domain.spec import assemble_spec

    legacy, _ = assemble_spec(ANALYZE, DESIGN, REVIEW, [], [], [])
    assert "scope" not in legacy and legacy["open_questions"] == []
    scope = {"in_scope": ["校验"], "open_questions": ["待核对边界", "上游负责人？"]}
    analyze = dict(ANALYZE, scope=scope, open_questions=["待核对边界"])
    content, _ = assemble_spec(analyze, DESIGN, REVIEW, [], [], [])
    assert content["open_questions"] == ["待核对边界", "上游负责人？"]
    assert analyze["open_questions"] == ["待核对边界"]


def test_design_respects_explicit_task_types_including_revision_followups():
    scope = {"in_scope": ["库存校验与单测"], "task_types": ["后端", "测试"]}
    analyzed = _gate("analyze", dict(ANALYZE, scope=scope))
    extra = dict(DESIGN, tasks=[*DESIGN["tasks"], "[文档] 记录待确认假设（清单；预估 1h）"])
    gate = validate_step("design", json.dumps(extra), 2, scope=analyzed.output["scope"])
    assert not gate.passed and gate.reason == "invalid_output"
    assert gate.errors[0]["loc"] == ["tasks", 3] and gate.output["tasks"] == extra["tasks"]
    assert validate_step("design", json.dumps(DESIGN), 2, scope=scope).passed
    expanded = dict(scope, task_types=["后端", "测试", "文档"])
    assert validate_step("design", json.dumps(extra), 2, scope=expanded).passed
    assert _gate("design", extra).passed  # Legacy analysis has no type restrictions.
    assert not _gate("analyze", dict(ANALYZE, scope=dict(scope, task_types=["未知"]))).passed


def test_design_uses_the_explicit_unchanged_upstream_contract():
    req = {"raw_text": "只改库存校验。沿用上游 PATCH /v2/items/{id}，契约保持不变。"}
    scope = {"in_scope": ["库存校验"], "fixed_contract": "PATCH /v2/items/{id}"}
    analyzed = _gate("analyze", dict(ANALYZE, scope=scope))
    assert analyzed.output["scope"]["fixed_contract"] == scope["fixed_contract"]
    wrong = dict(DESIGN, contract=dict(DESIGN["contract"], method="POST", path="/internal/validate"))
    gate = validate_step("design", json.dumps(wrong), 2, req=req, scope=scope)
    assert not gate.passed and gate.reason == "invalid_output"
    assert [e["loc"] for e in gate.errors] == [["contract", "method"], ["contract", "path"]]
    assert all(scope["fixed_contract"] in e["msg"] for e in gate.errors)
    assert gate.output["contract"]["path"] == "/internal/validate"
    correct = dict(wrong, contract=dict(wrong["contract"], method="PATCH", path="/v2/items/{id}"))
    assert validate_step("design", json.dumps(correct), 2, req=req, scope=scope).passed


@pytest.mark.parametrize(("raw_text", "fixed"), [
    ("沿用 GET /items", None),
    ("仅修改商品校验", "GET /items"),
    ("已有 GET /items，另有 POST /items", "GET /items"),
    ("将 GET /items 改为 POST，路径不变", "GET /items"),
    ("沿用 HEAD /items", "HEAD /items"),
    ("沿用 OPTIONS /items", "OPTIONS /items"),
    ("同时涉及 GET /items 与 GET /orders", "GET /items"),
    ("沿用 GET /items/list", "GET /items"),
    ("沿用 GET /items", "DELETE /items"),
])
def test_no_contract_constraint_without_unambiguous_source(raw_text, fixed):
    scope = {"fixed_contract": fixed} if fixed else {}
    req = {"raw_text": raw_text}
    design = dict(DESIGN, contract=dict(DESIGN["contract"], method="PUT", path="/v3/items"))
    assert validate_step("design", json.dumps(design), 2, req=req, scope=scope).passed


def test_design_prompt_avoids_domain_examples_and_review_requires_root_citations():
    design = build_messages("design", {}, {}, [], None)[0]["content"]
    assert "/api/v1/refunds" not in design and "refund_id" not in design
    assert "fixed_contract" in design
    review = build_messages("review", {}, {}, [], None)[0]["content"]
    assert "顶层 citations" in review
    missing = dict(REVIEW)
    del missing["citations"]
    assert _gate("review", missing).reason == "invalid_output"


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
