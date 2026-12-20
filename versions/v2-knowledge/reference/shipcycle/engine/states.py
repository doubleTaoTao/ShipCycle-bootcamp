"""Run states and the legal transitions between them (delivery-cycle layer)."""

READY, EXECUTING, VERIFYING = "ready", "executing", "verifying"
FEEDBACK, REPAIRING = "feedback", "repairing"
AWAITING_REVIEW, HANDED_OFF = "awaiting_review", "handed_off"
SUCCEEDED, FAILED, CANCELLED = "succeeded", "failed", "cancelled"

TERMINAL = {AWAITING_REVIEW, HANDED_OFF, SUCCEEDED, FAILED, CANCELLED}

TRANSITIONS: dict[str, set[str]] = {
    READY: {EXECUTING},
    EXECUTING: {VERIFYING},
    # SUCCEEDED: clarify/chat runs; EXECUTING: 顺序工作流：通过门禁进入下一步
    VERIFYING: {AWAITING_REVIEW, FEEDBACK, HANDED_OFF, SUCCEEDED, EXECUTING},
    FEEDBACK: {REPAIRING, HANDED_OFF},
    REPAIRING: {EXECUTING},
    HANDED_OFF: {READY},  # a human may resume
}


class IllegalTransition(RuntimeError):
    pass


def check_transition(src: str, dst: str) -> None:
    if dst in (CANCELLED, FAILED) and src not in TERMINAL:
        return  # any live state may be cancelled or fail
    if dst not in TRANSITIONS.get(src, set()):
        raise IllegalTransition(f"不允许的状态转移：{src} → {dst}")
