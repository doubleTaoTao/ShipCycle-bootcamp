"""Unit tests for analyze_scope and build_code_task (Task 3)."""
from shipcycle.domain.scope import analyze_scope, build_code_task

REPO = ["orders/__init__.py", "orders/refund.py", "tests/test_refund.py", "README.md"]

SPEC_CONTENT = {
    "user_story": "作为收银员，我希望退款不超过实付金额，以便防止超额退款。",
    "acceptance_criteria": [
        "【正常】假如订单已支付，当退款金额<=实付金额，那么退款成功。",
        "【异常】假如退款金额>实付金额，当提交退款，那么返回 REFUND_AMOUNT_EXCEEDED。",
    ],
    "tasks": [
        "[后端] 修改 orders/refund.py 增加金额校验（后端接口；预估 2h）",
        "[测试] 补充 tests/test_refund.py 验收用例（测试代码；预估 1h）",
    ],
    "contract": {
        "method": "POST",
        "path": "/api/v1/refunds",
        "errors": [{"code": "REFUND_AMOUNT_EXCEEDED"}, {"code": "REFUND_AMOUNT_INVALID"}],
    },
}


def test_scope_from_contract_resource():
    r = analyze_scope({"contract": {"path": "/api/v1/refunds"}, "tasks": []}, REPO)
    assert r.matched == ["orders/refund.py", "tests/test_refund.py"]
    assert r.allowed_paths == ["orders/", "tests/"]
    assert r.gaps == []


def test_scope_explicit_path_matched():
    r = analyze_scope({"contract": {"path": "/api/v1/refunds"},
                       "tasks": ["[后端] 改 orders/refund.py"]}, REPO)
    assert "orders/refund.py" in r.matched


def test_scope_explicit_missing_path_is_gap():
    r = analyze_scope({"contract": {"path": "/api/v1/refunds"},
                       "tasks": ["[后端] 改 orders/missing.py"]}, REPO)
    assert r.gaps == ["orders/missing.py 不存在"]


def test_scope_nothing_matched_is_gap():
    r = analyze_scope({"contract": {"path": "/api/v1/invoices"}, "tasks": []}, REPO)
    assert r.matched == [] and r.gaps == ["无法从规格定位到任何文件"]


def test_scope_ignores_path_params():
    r = analyze_scope({"contract": {"path": "/api/v1/refunds/{refund_id}"}, "tasks": []}, REPO)
    assert "orders/refund.py" in r.matched


def test_scope_root_file_uses_filename_as_allowed_path():
    repo = ["README.md", "orders/refund.py"]
    r = analyze_scope({"contract": {"path": "/api/v1/refunds"}, "tasks": []}, repo)
    assert "orders/" in r.allowed_paths


def test_build_code_task_contains_contract_and_tasks():
    text = build_code_task(SPEC_CONTENT, "退款金额上限")
    assert "POST /api/v1/refunds" in text
    assert "REFUND_AMOUNT_EXCEEDED" in text
    assert text.splitlines()[-1] == "只修改与上述任务相关的文件，并补齐对应测试。"


def test_build_code_task_last_line_fixed():
    text = build_code_task({}, "任务")
    assert text.splitlines()[-1] == "只修改与上述任务相关的文件，并补齐对应测试。"
