"""Unit tests for compile and contract gates (Task 4)."""
from pathlib import Path

import pytest

from shipcycle.runners.workspace import Workspace

SAMPLE_REPO = Path(__file__).resolve().parents[5] / "shared" / "sample-repo"


@pytest.fixture
def ws_good(tmp_path):
    """Workspace with GOOD_REFUND applied (all three original gates pass)."""
    from tests.conftest import GOOD_REFUND
    ws = Workspace.create(str(tmp_path / "ws"), "run_v", str(SAMPLE_REPO))
    ws.write_file("orders/refund.py", GOOD_REFUND)
    return ws


@pytest.fixture
def ws_plain(tmp_path):
    """Workspace with no changes (original files, no patch needed for compile test)."""
    return Workspace.create(str(tmp_path / "ws"), "run_v2", str(SAMPLE_REPO))


def test_gates_order_without_contract(ws_good):
    from shipcycle.engine.verify import verify_code
    r = verify_code(ws_good, "completed", 60)
    assert [g["name"] for g in r["gates"]] == ["structure", "compile", "ruff", "pytest"]
    assert r["passed"]


def test_compile_gate_fails_on_syntax_error(ws_plain):
    from shipcycle.engine.verify import verify_code
    ws_plain.write_file("orders/refund.py", "def broken(:\n")
    r = verify_code(ws_plain, "completed", 60)
    names = [g["name"] for g in r["gates"]]
    assert "compile" in names
    failed = next(g for g in r["gates"] if g["name"] == "compile")
    assert failed["status"] == "fail"
    assert not r["passed"]


def test_repair_recompiles_equal_size_edits_in_the_same_second(ws_plain):
    import os

    from shipcycle.engine.verify import verify_code
    from tests.conftest import BAD_REFUND, GOOD_REFUND

    for source, expected in [(BAD_REFUND, False), (GOOD_REFUND, True)]:
        ws_plain.write_file("orders/refund.py", source)
        os.utime(ws_plain.root / "orders/refund.py", (1700000000, 1700000000))
        result = verify_code(ws_plain, "completed", 60)
        assert result["passed"] is expected, result


def test_contract_gate_pass_when_code_present(ws_good):
    from shipcycle.engine.verify import verify_code
    contract = {"errors": [{"code": "REFUND_AMOUNT_EXCEEDED"}]}
    r = verify_code(ws_good, "completed", 60, contract)
    names = [g["name"] for g in r["gates"]]
    assert "contract" in names
    assert r["passed"]


def test_contract_gate_fails_missing_error_code(ws_good):
    from shipcycle.engine.verify import verify_code
    contract = {"errors": [{"code": "REFUND_AMOUNT_EXCEEDED"}, {"code": "ORDER_NOT_FOUND"}]}
    r = verify_code(ws_good, "completed", 60, contract)
    last = r["gates"][-1]
    assert last == {
        "name": "contract",
        "status": "fail",
        "detail": "契约错误码未在改动中出现：ORDER_NOT_FOUND",
    }
    assert not r["passed"]


def test_contract_gate_skipped_when_none(ws_good):
    from shipcycle.engine.verify import verify_code
    r = verify_code(ws_good, "completed", 60, None)
    assert all(g["name"] != "contract" for g in r["gates"])
