"""Board derivation rules (spec 5.2): one case per rule plus fallbacks and role checks."""
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

from shipcycle.domain.board import derive, rank, summarize

NOW = datetime(2026, 12, 19, 10, 0, tzinfo=UTC)


def mk_req(status="pending", age=60):
    return SimpleNamespace(status=status, updated_at=NOW - timedelta(minutes=age))


def mk_run(kind, state, age=10, number="PAY-R-1", cycle_count=1, max_repairs=3, finished=False):
    created = NOW - timedelta(minutes=age)
    return SimpleNamespace(id=f"id-{number}", number=number, kind=kind, state=state,
                           cycle_count=cycle_count, max_repairs=max_repairs,
                           created_at=created, finished_at=created if finished else None)


def mk_spec(version=1, status="draft", age=5, number="sp-1"):
    return SimpleNamespace(id=number, version=version, status=status, created_at=NOW - timedelta(minutes=age))


def case(req, runs=(), specs=(), role="developer", step_progress=None):
    return derive(req, list(runs), list(specs), role, step_progress=step_progress)


def test_clarify_new_requirement():
    out = case(mk_req())
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("decision", 1, "clarify")
    assert out["next"]["tone"] == "warn"


def test_clarify_running_is_working():
    out = case(mk_req(), [mk_run("clarify", "executing")])
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("working", 1, "watch_run")
    assert out["next"]["tone"] == "info" and out["next"]["min_role"] == "viewer"


def test_clarify_failed_needs_retry():
    out = case(mk_req(), [mk_run("clarify", "failed")])
    assert (out["stage"], out["next"]["code"], out["next"]["tone"]) == ("decision", "retry_clarify", "error")


def test_clarify_awaiting_review_waits_for_accept():
    out = case(mk_req(), [mk_run("clarify", "awaiting_review")])
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("review", 2, "accept_clarification")


def test_spec_draft_waits_for_maintainer():
    out = case(mk_req("clarified"),
               [mk_run("workflow", "awaiting_review", age=20), mk_run("clarify", "succeeded", age=40)],
               [mk_spec(1, "draft", age=30), mk_spec(2, "draft", age=5)])
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("review", 4, "confirm_spec")
    assert out["next"]["label"] == "待确认规格包 v2"
    assert out["next"]["actionable"] is False  # developer
    assert out["stage"] != "decision"


def test_spec_draft_actionable_for_maintainer_and_owner():
    for role in ("maintainer", "owner"):
        out = case(mk_req("clarified"), [mk_run("workflow", "awaiting_review", age=3)],
                   [mk_spec(1, "draft", age=2)], role=role)
        assert out["stage"] == "review" and out["next"]["actionable"] is True


def test_no_spec_starts_workflow():
    out = case(mk_req("clarified"), [mk_run("clarify", "succeeded", age=30)])
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("decision", 3, "start_workflow")


def test_workflow_running_reports_step_progress():
    out = case(mk_req("clarified"), [mk_run("workflow", "executing", age=1)], step_progress=(2, 3))
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("working", 3, "watch_run")
    assert out["next"]["label"] == "规格工作流 · 设计 2/3"
    assert out["latest_run"]["step_index"] == 2 and out["latest_run"]["step_total"] == 3


def test_workflow_failed_needs_retry():
    out = case(mk_req("clarified"), [mk_run("workflow", "failed", age=1)])
    assert (out["stage"], out["next"]["code"], out["next"]["tone"]) == ("decision", "retry_workflow", "error")


def test_code_running_shows_repairs():
    out = case(mk_req("active"), [mk_run("code", "executing", age=1, cycle_count=2, max_repairs=3)])
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("working", 5, "watch_run")
    assert out["next"]["label"] == "代码运行 · 修复 1/3"


def test_code_awaiting_review():
    out = case(mk_req("active"), [mk_run("code", "awaiting_review", age=1)])
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("review", 6, "review_run")


def test_code_failed_needs_retry():
    out = case(mk_req("active"), [mk_run("code", "failed", age=1)])
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("decision", 5, "retry_code")
    assert out["next"]["tone"] == "error"


def test_active_without_code_run_starts_code():
    out = case(mk_req("active"), [mk_run("workflow", "succeeded", age=9)], [mk_spec(1, "confirmed", age=8)])
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("decision", 5, "start_code")


def test_done_is_delivery():
    out = case(mk_req("done"), [mk_run("code", "succeeded", age=1)], [mk_spec(1, "confirmed", age=2)])
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("delivery", 7, "none")


def test_handed_off_goes_to_decision():
    out = case(mk_req(), [mk_run("clarify", "handed_off", age=1)])
    assert (out["stage"], out["phase"], out["next"]["code"]) == ("decision", 1, "resolve_handoff")
    assert out["next"]["tone"] == "warn"


def test_cancelled_run_is_ignored():
    out = case(mk_req(), [mk_run("clarify", "cancelled", age=1)])
    assert (out["stage"], out["next"]["code"]) == ("decision", "clarify")
    assert out["latest_run"] is None


def test_rank_and_non_member_not_actionable():
    assert rank(None) < rank("viewer") < rank("developer") < rank("maintainer") < rank("owner")
    out = case(mk_req("clarified"), [mk_run("workflow", "awaiting_review", age=3)],
               [mk_spec(1, "draft", age=2)], role=None)
    assert out["next"]["actionable"] is False


def test_derive_does_not_mutate_inputs():
    req, runs, specs = mk_req("clarified"), [mk_run("clarify", "succeeded", age=30)], [mk_spec(1, "draft", age=2)]
    snapshot = (req.status, [r.state for r in runs], [s.status for s in specs])
    derive(req, runs, specs, "owner")
    assert (req.status, [r.state for r in runs], [s.status for s in specs]) == snapshot


def test_updated_at_uses_latest_of_three_sources():
    out = case(mk_req("clarified", age=100), [mk_run("workflow", "awaiting_review", age=30, finished=True)],
               [mk_spec(1, "draft", age=5)])
    assert out["updated_at"] == NOW - timedelta(minutes=5)
    out = case(mk_req("clarified", age=1), [mk_run("workflow", "awaiting_review", age=30, finished=True)],
               [mk_spec(1, "draft", age=5)])
    assert out["updated_at"] == NOW - timedelta(minutes=1)


def test_summarize_counts_by_stage_and_actionable():
    items = [
        {"stage": "decision", "next": {"code": "clarify", "tone": "warn", "actionable": True}},
        {"stage": "review", "next": {"code": "confirm_spec", "tone": "accent", "actionable": False}},
        {"stage": "decision", "next": {"code": "retry_code", "tone": "error", "actionable": True}},
        {"stage": "decision", "next": {"code": "resolve_handoff", "tone": "warn", "actionable": True}},
        {"stage": "working", "next": {"code": "watch_run", "tone": "info", "actionable": True}},
        {"stage": "review", "next": {"code": "review_run", "tone": "accent", "actionable": True}},
        {"stage": "delivery", "next": {"code": "none", "tone": "success", "actionable": True}},
    ]
    assert summarize(items) == {"decision": 3, "working": 1, "review": 2, "delivery": 1, "actionable": 4, "error": 2}
