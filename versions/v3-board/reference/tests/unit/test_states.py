"""Run 状态分组与合法转移。"""
import pytest

from shipcycle.engine.states import (
    AWAITING_REVIEW,
    CANCELLED,
    EXECUTING,
    FAILED,
    HANDED_OFF,
    LIVE,
    READY,
    REPAIRING,
    STOPPED,
    SUCCEEDED,
    TERMINAL,
    WAITING,
    IllegalTransition,
    check_transition,
)


def test_waiting_is_not_terminal():
    assert WAITING == {AWAITING_REVIEW, HANDED_OFF}
    assert TERMINAL == {SUCCEEDED, FAILED, CANCELLED}
    assert STOPPED == WAITING | TERMINAL
    assert LIVE.isdisjoint(STOPPED)


def test_live_can_handoff_and_waiting_can_cancel():
    check_transition(EXECUTING, HANDED_OFF)
    check_transition(AWAITING_REVIEW, SUCCEEDED)
    check_transition(AWAITING_REVIEW, REPAIRING)
    check_transition(AWAITING_REVIEW, CANCELLED)
    check_transition(HANDED_OFF, READY)
    check_transition(HANDED_OFF, CANCELLED)


def test_terminal_cannot_leave():
    with pytest.raises(IllegalTransition):
        check_transition(SUCCEEDED, READY)
    with pytest.raises(IllegalTransition):
        check_transition(AWAITING_REVIEW, READY)


def test_waiting_cannot_fail_from_worker():
    with pytest.raises(IllegalTransition):
        check_transition(AWAITING_REVIEW, FAILED)
