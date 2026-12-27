"""CI gate: apply_ci_result state machine + inject_ci test helper."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.engine import states as S
from shipcycle.engine.events import set_state
from shipcycle.store.db import new_session
from shipcycle.store.tables_runs import Run, RunCycle


def repair_count(s: Session, run: Run) -> int:
    """Count RunCycle rows where decision == 'repair'."""
    from sqlalchemy import func
    return s.scalar(select(func.count()).select_from(RunCycle).where(
        RunCycle.run_id == run.id, RunCycle.decision == "repair")) or 0


class CIConflict(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def apply_ci_result(s: Session, run: Run, head_sha: str, conclusion: str,
                    failed_steps: list[str], *, source: str = "webhook") -> str:
    """Apply a CI webhook result to run state. Returns 'noop'|'review'|'repair'|'handoff'.

    Raises CIConflict on invalid transitions.
    """
    if run.kind != "code":
        raise CIConflict("CI_NOT_CODE_RUN")

    ci_ref = run.ci_ref or {}
    if ci_ref.get("head_sha") == head_sha and ci_ref.get("conclusion") == conclusion:
        return "noop"

    if head_sha != run.head_sha:
        raise CIConflict("CI_STALE")

    if run.state != S.VERIFYING:
        raise CIConflict("CI_NOT_WAITING")

    if conclusion == "pass":
        run.ci_ref = {"head_sha": head_sha, "conclusion": "pass", "source": source}
        set_state(s, run, S.AWAITING_REVIEW, "CI 通过")
        return "review"

    # conclusion == "fail"
    max_repairs = run.max_repairs
    repairs = repair_count(s, run)
    fail_reason = "CI 未通过：" + "、".join(failed_steps) if failed_steps else "CI 未通过"

    # Mark the latest RunCycle as repair or handoff so repair_count stays accurate
    latest = s.scalar(select(RunCycle).where(RunCycle.run_id == run.id)
                      .order_by(RunCycle.seq.desc()))
    if latest is not None:
        latest.reason = fail_reason

    run.ci_ref = {"head_sha": head_sha, "conclusion": "fail", "source": source}

    if repairs < max_repairs:
        if latest is not None:
            latest.decision = "repair"
        set_state(s, run, S.FEEDBACK, fail_reason)
        stop_reason = "CI 未通过，请只针对以下检查修复：" + "、".join(failed_steps) if failed_steps else "CI 未通过"
        set_state(s, run, S.REPAIRING, "CI 失败，准备修复")
        run.stop_reason = stop_reason
        return "repair"

    if latest is not None:
        latest.decision = "handoff"
    set_state(s, run, S.FEEDBACK, fail_reason)
    set_state(s, run, S.HANDED_OFF, f"CI 未通过，修复次数已达上限 {max_repairs}")
    return "handoff"


def inject_ci(run_id: str, conclusion: str, failed_steps: list[str] | None = None) -> str:
    """Test helper: open new session and apply CI result with source='fake'."""
    from shipcycle.worker.dispatch import dispatch_run
    s = new_session()
    try:
        run = s.get(Run, run_id)
        result = apply_ci_result(s, run, run.head_sha, conclusion,
                                 failed_steps or [], source="fake")
        s.commit()
    finally:
        s.close()
    if result == "repair":
        dispatch_run(run_id)
    return result
