import json

import pytest

from shipcycle.config import get_settings
from shipcycle.runners.providers.base import ModelResponse
from shipcycle.seed import seed_knowledge
from shipcycle.store.db import new_session
from shipcycle.store.tables_runs import Run
from shipcycle.store.tables_specs import SpecPackage, WorkflowStep, WorkflowStepAttempt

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
BLOCKED = {"verdict": "changes_requested", "summary": "缺少幂等要求",
           "issues": [{"severity": "blocker", "area": "幂等", "description": "接口未要求 Idempotency-Key",
                       "evidence_refs": [1], "suggestion": "补充幂等约束"}], "citations": [1]}
OUT_OF_SCOPE = {
    "verdict": "changes_requested", "summary": "设计超出原始范围", "citations": [1],
    "issues": [{"severity": "blocker", "area": "范围", "description": "错误地新增前端和落库任务",
                "evidence_refs": [1], "suggestion": "删除前端和落库任务"}],
}
INCONSISTENT = {
    "verdict": "changes_requested", "summary": "已删除越界任务，仍有两条建议", "citations": [1],
    "issues": [{"severity": "major", "area": "业务边界", "description": "说明拒绝路径的落库职责",
                "evidence_refs": [1]},
               {"severity": "major", "area": "参数", "description": "明确非法类型的处理方",
                "evidence_refs": [1]}],
}


@pytest.fixture(autouse=True)
def _corpus(db):
    """Workflow steps retrieve from the seeded corpus; the base db fixture leaves it empty."""
    seed_knowledge()


def _resp(payload, p=100, c=50):
    return ModelResponse(json.dumps(payload, ensure_ascii=False), prompt_tokens=p, completion_tokens=c, latency_ms=3)


def _new_req(u, title="退款接口增加金额上限校验", raw="退款不能超过原订单金额"):
    return u.post("/projects/PAY/requirements", {"title": title, "raw_text": raw}).json()


def test_workflow_runs_three_steps_and_creates_spec(api, script_provider):
    u = api("daniel")
    req = _new_req(u)
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(REVIEW))
    r = u.post(f"/requirements/{req['number']}/spec-workflow")
    assert r.status_code == 202, r.text
    run = u.get(f"/runs/{r.json()['run']['number']}").json()
    assert run["kind"] == "workflow" and run["state"] == "awaiting_review"
    assert run["output"]["spec_version"] == 1 and len(run["output"]["content_hash"]) == 64
    steps = u.get(f"/runs/{run['number']}/steps").json()
    assert [s["step_key"] for s in steps] == ["analyze", "design", "review"]
    assert all(s["status"] == "passed" and s["attempts"][0]["evidence"] for s in steps)
    assert steps[0]["attempts"][0]["evidence"][0]["ref"] == 1
    specs = u.get(f"/requirements/{req['number']}/specs").json()
    assert len(specs) == 1 and specs[0]["status"] == "draft" and specs[0]["version"] == 1
    assert u.get("/projects/PAY").json()["specs"] == 1
    detail = u.get(f"/specs/{specs[0]['id']}").json()
    assert detail["content"]["contract"]["path"] == "/api/v1/refunds"
    assert detail["content"]["citations"]["analyze"] == [1] and detail["citations"]
    # model calls and events are on the same trace
    calls = u.get(f"/runs/{run['number']}/model-calls").json()
    assert len(calls) == 3 and [c["cycle"] for c in calls] == [1, 2, 3]
    assert run["prompt_tokens"] == 300


def test_gate_failure_retries_with_feedback_and_keeps_attempts(api, script_provider):
    u = api("daniel")
    req = _new_req(u)
    bad = dict(ANALYZE, citations=[9])
    script_provider(_resp(bad), _resp(ANALYZE), _resp(DESIGN), _resp(REVIEW))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "awaiting_review"
    steps = {s["step_key"]: s for s in u.get(f"/runs/{run['number']}/steps").json()}
    assert steps["analyze"]["attempt_count"] == 2 and steps["analyze"]["status"] == "passed"
    a1, a2 = steps["analyze"]["attempts"]
    assert a1["status"] == "failed" and a1["gate"]["passed"] is False and a1["gate"]["errors"]
    assert a2["status"] == "passed" and "校验" in (a2["feedback"] or "")


def test_fixed_upstream_route_is_corrected_before_review(api, script_provider):
    u = api("henry")
    req = _new_req(u, raw="只修复内部计算，沿用上游契约 POST /api/v1/refunds。")
    scope = {"in_scope": ["修复内部计算"], "fixed_contract": "POST /api/v1/refunds"}
    invented = dict(DESIGN, contract=dict(DESIGN["contract"], path="/internal-functions"))
    provider = script_provider(*map(_resp, [dict(ANALYZE, scope=scope), invented, DESIGN, REVIEW]))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "awaiting_review"
    steps = u.get(f"/runs/{run['number']}/steps").json()
    assert [s["attempt_count"] for s in steps] == [1, 2, 1]
    assert steps[1]["attempts"][0]["gate"]["reason"] == "invalid_output"
    assert "contract.path" in provider.calls[2][1]["content"]
    assert "/internal-functions" not in provider.calls[-1][1]["content"]


def test_retry_exhaustion_hands_off(api, script_provider):
    u = api("daniel")
    req = _new_req(u)
    script_provider(ModelResponse("bad"), ModelResponse("still bad"))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "handed_off" and "重试次数已达上限" in run["stop_reason"]
    steps = {s["step_key"]: s for s in u.get(f"/runs/{run['number']}/steps").json()}
    assert steps["analyze"]["status"] == "failed" and steps["analyze"]["attempt_count"] == 2


def test_review_blockers_trigger_design_revision(api, script_provider):
    u = api("daniel")
    req = _new_req(u)
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(BLOCKED), _resp(DESIGN), _resp(REVIEW))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "awaiting_review"
    steps = {s["step_key"]: s for s in u.get(f"/runs/{run['number']}/steps").json()}
    assert steps["design"]["attempt_count"] == 2 and steps["review"]["attempt_count"] == 2
    assert steps["review"]["attempts"][0]["status"] == "failed"
    assert steps["review"]["attempts"][1]["status"] == "passed"
    # the revised design attempt received the review feedback
    assert "幂等" in (steps["design"]["attempts"][1]["feedback"] or "")


def test_rereview_receives_previous_blockers(api, script_provider):
    u = api("daniel")
    req = _new_req(u)
    p = script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(BLOCKED), _resp(DESIGN), _resp(REVIEW))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "awaiting_review"
    first_review, second_review = p.calls[2][1]["content"], p.calls[4][1]["content"]
    assert "上一轮阻断问题" not in first_review
    assert "## 上一轮阻断问题" in second_review and "接口未要求 Idempotency-Key" in second_review


def test_correct_inconsistent_rereview_without_revising_design_again(api, script_provider):
    """PAY-R-34: a revised design still has a separate review correction budget."""
    u = api("henry")
    req = _new_req(u, raw="只改退款函数和单元测试，事务和幂等由上游负责。")
    scope = {"in_scope": ["校验可退余额"], "excluded": ["前端改造"],
             "upstream": ["订单服务管理事务"], "open_questions": []}
    design = dict(DESIGN, tasks=["[后端] 校验余额（函数；预估 1h）", "[测试] 覆盖超限（单测；预估 1h）",
                                 "[测试] 覆盖正常退款（单测；预估 1h）"])
    first = dict(DESIGN, tasks=[*design["tasks"], "[前端] 预校验（表单；预估 1h）", "[数据] 落库（表；预估 2h）"])
    p = script_provider(*map(_resp, [dict(ANALYZE, scope=scope), first, OUT_OF_SCOPE, design,
                                     INCONSISTENT, dict(INCONSISTENT, verdict="approve")]))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "awaiting_review"
    steps = u.get(f"/runs/{run['number']}/steps").json()
    assert [s["attempt_count"] for s in steps] == [1, 2, 3]
    assert [a["gate"]["reason"] for a in steps[2]["attempts"]] == ["blocked", "inconsistent_review", "passed"]
    assert all("订单服务管理事务" in call[1]["content"] for call in p.calls[1:])
    correction = p.calls[-1][1]["content"]
    assert OUT_OF_SCOPE["issues"][0]["description"] in correction
    assert INCONSISTENT["summary"] in correction
    assert all(issue["description"] in correction for issue in INCONSISTENT["issues"])
    specs = u.get(f"/requirements/{req['number']}/specs").json()
    assert len(specs) == 1 and specs[0]["status"] == "draft"
    result = u.get(f"/specs/{specs[0]['id']}").json()["content"]
    assert result["tasks"] == design["tasks"]
    assert [i["severity"] for i in result["review"]["issues"]] == ["major", "major"]


@pytest.mark.parametrize(("bad", "reason"), [
    (dict(BLOCKED, verdict="approve"), "inconsistent_review"),
    (dict(BLOCKED, citations=[999]), "invalid_output"),
])
def test_correct_review_before_spending_revision_budget(api, script_provider, bad, reason):
    u = api("daniel")
    req = _new_req(u)
    script_provider(*map(_resp, [ANALYZE, DESIGN, bad, BLOCKED, DESIGN, REVIEW]))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "awaiting_review"
    steps = u.get(f"/runs/{run['number']}/steps").json()
    assert [s["attempt_count"] for s in steps] == [1, 2, 3]
    assert [a["gate"]["reason"] for a in steps[2]["attempts"]] == [reason, "blocked", "passed"]


def test_gap_pauses_and_resume_continues(api, script_provider, monkeypatch):
    u = api("daniel")
    req = _new_req(u)
    monkeypatch.setattr(get_settings(), "knowledge_min_score", 0.999)
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "handed_off" and "知识缺口" in run["stop_reason"]
    steps = {s["step_key"]: s for s in u.get(f"/runs/{run['number']}/steps").json()}
    assert steps["analyze"]["status"] == "gap"
    monkeypatch.setattr(get_settings(), "knowledge_min_score", 0.15)
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(REVIEW))
    resumed = u.post(f"/runs/{run['number']}/resume").json()["run"]
    assert resumed["state"] == "awaiting_review"
    steps = {s["step_key"]: s for s in u.get(f"/runs/{run['number']}/steps").json()}
    assert steps["analyze"]["attempt_count"] == 2 and steps["analyze"]["status"] == "passed"
    assert [a["status"] for a in steps["analyze"]["attempts"]] == ["gap", "passed"]


def test_confirm_requires_maintainer_and_locks_version(api, script_provider):
    u = api("daniel")
    req = _new_req(u)
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(REVIEW))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    spec = u.get(f"/requirements/{req['number']}/specs").json()[0]
    r = u.post(f"/specs/{spec['id']}/confirm")
    assert r.status_code == 403 and r.json()["error"]["code"] == "ROLE_TOO_LOW"
    oliver = api("oliver")
    confirmed = oliver.post(f"/specs/{spec['id']}/confirm")
    assert confirmed.status_code == 200, confirmed.text
    body = confirmed.json()
    assert body["status"] == "confirmed" and body["confirmed_by"]["login"] == "oliver" and body["confirmed_at"]
    assert u.get(f"/requirements/{req['number']}").json()["status"] == "active"
    # a maintainer re-confirming a locked package hits SPEC_NOT_DRAFT (a developer is refused earlier, 403)
    again = oliver.post(f"/specs/{spec['id']}/confirm")
    assert again.status_code == 409 and again.json()["error"]["code"] == "SPEC_NOT_DRAFT"
    assert u.get(f"/runs/{run['number']}").json()["state"] == "succeeded"


def test_new_version_supersedes_old_and_high_role_citations_are_redacted(api, script_provider):
    u = api("daniel")
    req = _new_req(u)
    # first workflow by oliver (maintainer) so evidence may include maintainer-only docs
    oliver = api("oliver")
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(REVIEW))
    oliver.post(f"/requirements/{req['number']}/spec-workflow")
    v1 = oliver.get(f"/requirements/{req['number']}/specs").json()[0]
    oliver.post(f"/specs/{v1['id']}/confirm")
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(REVIEW))
    u.post(f"/requirements/{req['number']}/spec-workflow")
    specs = u.get(f"/requirements/{req['number']}/specs").json()
    v2 = next(x for x in specs if x["version"] == 2)
    assert next(x for x in specs if x["id"] == v1["id"])["status"] == "confirmed"
    oliver.post(f"/specs/{v2['id']}/confirm")
    specs = u.get(f"/requirements/{req['number']}/specs").json()
    assert next(x for x in specs if x["id"] == v1["id"])["status"] == "superseded"
    assert next(x for x in specs if x["id"] == v2["id"])["status"] == "confirmed"


def test_developer_sees_redacted_high_role_citations(api, script_provider):
    oliver = api("oliver")
    req = _new_req(oliver)
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(REVIEW))
    run_number = oliver.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]["number"]
    spec_id = oliver.get(f"/requirements/{req['number']}/specs").json()[0]["id"]

    secret = {"ref": 2, "chunk_id": "chk_secret", "document_id": "doc_secret", "slug": "settlement-secrets",
              "title": "对账与密钥管理 SOP", "version": "2.1", "doc_type": "other", "min_role": "maintainer",
              "heading_path": "密钥轮换", "line_start": 1, "line_end": 2, "seq": 1, "score": 0.5,
              "content": "对账密钥每 90 天轮换一次"}
    s = new_session()
    run = s.scalar(select_run(run_number))
    step = s.scalar(select_step(run.id, "analyze"))
    att = s.scalar(select_attempt(step.id))
    att.evidence = [*(att.evidence or []), secret]
    spec = s.get(SpecPackage, spec_id)
    spec.citations = [*(spec.citations or []), secret]
    s.commit()
    s.close()

    daniel = api("daniel")
    steps = {x["step_key"]: x for x in daniel.get(f"/runs/{run_number}/steps").json()}
    redacted = steps["analyze"]["attempts"][0]["evidence"][-1]
    assert redacted == {"ref": 2, "redacted": True, "min_role": "maintainer"}
    detail = daniel.get(f"/specs/{spec_id}").json()
    assert detail["citations"][-1] == {"ref": 2, "redacted": True, "min_role": "maintainer"}
    # a maintainer still sees the full citation
    full = oliver.get(f"/specs/{spec_id}").json()["citations"][-1]
    assert full["slug"] == "settlement-secrets" and "content" in full


def select_run(number: str):
    from sqlalchemy import select
    return select(Run).where(Run.number == number)


def select_step(run_id: str, step_key: str):
    from sqlalchemy import select
    return select(WorkflowStep).where(WorkflowStep.run_id == run_id, WorkflowStep.step_key == step_key)


def select_attempt(step_id: str):
    from sqlalchemy import select
    return select(WorkflowStepAttempt).where(WorkflowStepAttempt.step_id == step_id).order_by(
        WorkflowStepAttempt.attempt)


def test_revision_rounds_exhausted_hands_off(api, script_provider):
    u = api("daniel")
    req = _new_req(u)
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(BLOCKED), _resp(DESIGN), _resp(BLOCKED))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "handed_off" and "已修订 1 轮" in run["stop_reason"]
    steps = {s["step_key"]: s for s in u.get(f"/runs/{run['number']}/steps").json()}
    assert steps["design"]["attempt_count"] == 2 and steps["review"]["attempt_count"] == 2
    assert steps["review"]["status"] == "failed"


def test_resume_preserves_legacy_review_history_but_retry_starts_fresh(api, script_provider):
    u = api("henry")
    req = _new_req(u, raw="只改退款函数和单元测试，幂等由上游负责。")
    script_provider(*map(_resp, [ANALYZE, DESIGN, OUT_OF_SCOPE, DESIGN, INCONSISTENT, INCONSISTENT]))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "handed_off"
    assert not u.get(f"/requirements/{req['number']}/specs").json()
    path = f"/runs/{run['number']}"
    # Simulate an existing database with only passed/errors in gate and no structured scope.
    with new_session() as s:
        for key in ("analyze", "design", "review"):
            step = s.scalar(select_step(run["id"], key))
            for att in s.scalars(select_attempt(step.id)):
                att.gate = {k: att.gate[k] for k in ("passed", "errors")}
                if key == "analyze":
                    att.output = ANALYZE
        s.commit()

    # Neither of the last two reviews contains the blocker that prompted the revision.
    p = script_provider(_resp(INCONSISTENT))
    resumed = u.post(path + "/resume").json()["run"]
    assert resumed["state"] == "handed_off" and len(p.calls) == 1
    prompt = p.calls[0][1]["content"]
    assert req["raw_text"] in prompt and OUT_OF_SCOPE["issues"][0]["description"] in prompt
    assert INCONSISTENT["summary"] in prompt
    assert all(i["description"] in prompt for i in INCONSISTENT["issues"])
    # A manual recheck can find a blocker but cannot buy another design round.
    p = script_provider(_resp(BLOCKED))
    resumed = u.post(path + "/resume").json()["run"]
    assert resumed["state"] == "handed_off" and len(p.calls) == 1
    # A new blocker does not erase the earlier boundary decision or the explanation of its fix.
    p = script_provider(_resp(BLOCKED))
    resumed = u.post(path + "/resume").json()["run"]
    assert resumed["state"] == "handed_off" and len(p.calls) == 1
    prompt = p.calls[0][1]["content"]
    assert OUT_OF_SCOPE["issues"][0]["description"] in prompt
    assert INCONSISTENT["summary"] in prompt
    assert BLOCKED["issues"][0]["description"] in prompt
    assert [s["attempt_count"] for s in u.get(path + "/steps").json()] == [1, 2, 6]
    assert not u.get(f"/requirements/{req['number']}/specs").json()

    p = script_provider(*map(_resp, [ANALYZE, DESIGN, BLOCKED, DESIGN, REVIEW]))
    fresh = u.post(path + "/retry").json()["run"]
    assert fresh["number"] != run["number"] and fresh["state"] == "awaiting_review"
    assert len(p.calls) == 5
    assert OUT_OF_SCOPE["issues"][0]["description"] not in p.calls[2][1]["content"]
    assert u.get(path).json()["state"] == "handed_off"


def test_explicit_failure_storage_requirement_still_blocks_on_resume(api, script_provider):
    u = api("henry")
    req = _new_req(u, raw="本次必须记录退款失败单和失败码。")
    blocker = dict(BLOCKED, issues=[dict(BLOCKED["issues"][0], area="数据", description="缺少失败单与失败码",
                                        suggestion="补充失败记录写入")], summary="需要失败记录")
    script_provider(*map(_resp, [ANALYZE, DESIGN, blocker, DESIGN, blocker]))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "handed_off"
    p = script_provider(_resp(blocker))
    resumed = u.post(f"/runs/{run['number']}/resume").json()["run"]
    assert resumed["state"] == "handed_off" and len(p.calls) == 1
    assert "缺少失败单与失败码" in p.calls[0][1]["content"]
    assert not u.get(f"/requirements/{req['number']}/specs").json()


def test_resume_after_gap_during_revision_remaps_review_evidence(api, script_provider, monkeypatch):
    import shipcycle.engine.workflow as wf
    from shipcycle.knowledge.service import retrieve_evidence as real_retrieve

    u = api("henry")
    req = _new_req(u)
    # Ref 2 from analysis and ref 4 from the revised design disappear on later retrievals.
    chunks = iter([
        ["analysis", "analysis_lost"], ["analysis", "original"], ["blocker", "analysis"],
        [], ["design", "blocker", "analysis", "design_lost"], ["new", "blocker", "design", "analysis"],
    ])

    def retrieve(*args, **kwargs):
        names = next(chunks)
        if not names:
            return [], "资料待更新"
        template = real_retrieve(*args, **kwargs)[0][0]
        return [dict(template, chunk_id=name, ref=i, content=name) for i, name in enumerate(names, 1)], None

    monkeypatch.setattr(wf, "retrieve_evidence", retrieve)
    script_provider(*map(_resp, [dict(ANALYZE, citations=[1, 2]), DESIGN, BLOCKED]))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "handed_off" and "知识缺口" in run["stop_reason"]
    p = script_provider(_resp(dict(DESIGN, citations=[1, 4])), _resp(REVIEW))
    resumed = u.post(f"/runs/{run['number']}/resume").json()["run"]
    assert resumed["state"] == "awaiting_review" and len(p.calls) == 2, resumed.get("stop_reason")

    def citations(call, step):
        payload = call[1]["content"].split(f"## {step}步骤输出\n", 1)[1]
        return json.JSONDecoder().raw_decode(payload)[0]["citations"]

    assert citations(p.calls[0], "分析") == [3]
    assert citations(p.calls[1], "分析") == [4]
    assert citations(p.calls[1], "设计") == [3]
    for call in p.calls:
        message = call[1]["content"]
        assert "接口未要求 Idempotency-Key" in message
        assert "证据：2" in message
    steps = u.get(f"/runs/{run['number']}/steps").json()
    assert [s["attempt_count"] for s in steps] == [1, 3, 2]
    assert steps[0]["attempts"][0]["output"]["citations"] == [1, 2]
    assert steps[1]["attempts"][-1]["output"]["citations"] == [1, 4]
    assert steps[2]["attempts"][0]["output"]["issues"][0]["evidence_refs"] == [1]


def test_resume_after_gap_skips_passed_steps(api, script_provider, monkeypatch):
    import shipcycle.engine.workflow as wf
    from shipcycle.knowledge.service import retrieve_evidence as real_retrieve

    u = api("daniel")
    req = _new_req(u)
    calls = {"n": 0}

    def flaky(*args, **kwargs):
        calls["n"] += 1
        if calls["n"] == 2:  # the design step hits a knowledge gap on the first pass
            return [], "没有找到足够相关的资料（最高分 0.00 低于阈值 0.20）"
        return real_retrieve(*args, **kwargs)

    monkeypatch.setattr(wf, "retrieve_evidence", flaky)
    script_provider(_resp(ANALYZE), _resp(DESIGN), _resp(REVIEW))
    run = u.post(f"/requirements/{req['number']}/spec-workflow").json()["run"]
    assert run["state"] == "handed_off" and "知识缺口" in run["stop_reason"]
    steps = {s["step_key"]: s for s in u.get(f"/runs/{run['number']}/steps").json()}
    assert steps["analyze"]["status"] == "passed" and steps["analyze"]["attempt_count"] == 1
    assert steps["design"]["status"] == "gap" and steps["design"]["attempt_count"] == 1
    assert steps["design"]["attempts"][0]["gate"]["reason"] == "knowledge_gap"
    script_provider(_resp(DESIGN), _resp(REVIEW))
    resumed = u.post(f"/runs/{run['number']}/resume").json()["run"]
    assert resumed["state"] == "awaiting_review"
    steps = {s["step_key"]: s for s in u.get(f"/runs/{run['number']}/steps").json()}
    assert steps["analyze"]["attempt_count"] == 1  # already-passed analyze is not re-run
    assert [a["status"] for a in steps["design"]["attempts"]] == ["gap", "passed"]
    assert steps["review"]["status"] == "passed"
    cycles = [c["cycle"] for c in u.get(f"/runs/{run['number']}/model-calls").json()]
    assert cycles == [1, 2, 3]
    assert u.post(f"/runs/{run['number']}/resume").status_code == 409
    assert len(u.get(f"/requirements/{req['number']}/specs").json()) == 1
