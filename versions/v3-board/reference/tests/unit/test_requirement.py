"""需求状态只能按交付路径推进。"""
from types import SimpleNamespace

import pytest

from shipcycle.domain.requirement import advance


def test_pending_to_clarified():
    req = SimpleNamespace(status="pending")
    advance(req, "clarified")
    assert req.status == "clarified"


def test_cannot_skip_to_done():
    req = SimpleNamespace(status="pending")
    with pytest.raises(ValueError):
        advance(req, "done")


def test_active_to_done():
    req = SimpleNamespace(status="active")
    advance(req, "done")
    assert req.status == "done"
