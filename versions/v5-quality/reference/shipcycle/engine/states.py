"""Run states and the legal transitions between them (delivery-cycle layer)."""

READY, EXECUTING, VERIFYING = "ready", "executing", "verifying"
FEEDBACK, REPAIRING = "feedback", "repairing"
AWAITING_REVIEW, HANDED_OFF = "awaiting_review", "handed_off"
SUCCEEDED, FAILED, CANCELLED = "succeeded", "failed", "cancelled"

# 进行中：机器还在推进
LIVE = {READY, EXECUTING, VERIFYING, FEEDBACK, REPAIRING}
# 等待人工：机器已停，等人决定。不是终态。
WAITING = {AWAITING_REVIEW, HANDED_OFF}
# 真正终态：这一轮结束，不能再被 worker 改写
TERMINAL = {SUCCEEDED, FAILED, CANCELLED}
STOPPED = WAITING | TERMINAL

TRANSITIONS: dict[str, set[str]] = {
    READY: {EXECUTING, HANDED_OFF},
    EXECUTING: {VERIFYING, HANDED_OFF},
    # SUCCEEDED: 仅 chat；EXECUTING: 规格工作流本步通过后进入下一步
    VERIFYING: {AWAITING_REVIEW, FEEDBACK, HANDED_OFF, SUCCEEDED, EXECUTING},
    FEEDBACK: {REPAIRING, HANDED_OFF},
    REPAIRING: {EXECUTING, HANDED_OFF},
    AWAITING_REVIEW: {SUCCEEDED, REPAIRING, HANDED_OFF},
    HANDED_OFF: {READY, CANCELLED},  # 人工决定：续跑或终止
}


class IllegalTransition(RuntimeError):
    pass


def check_transition(src: str, dst: str) -> None:
    if dst == CANCELLED and src in (LIVE | WAITING):
        return  # 进行中或等待人工都可以取消
    if dst == FAILED and src in LIVE:
        return  # 只有机器仍在推进时才能标失败
    if dst not in TRANSITIONS.get(src, set()):
        raise IllegalTransition(f"不允许的状态转移：{src} → {dst}")
