"""Unit tests for Workspace.changed_files / read_changes / revert (Task 1)."""
from pathlib import Path

from shipcycle.runners.workspace import Workspace


def _make_ws(tmp_path: Path) -> Workspace:
    repo = tmp_path / "src"
    (repo / "orders").mkdir(parents=True)
    (repo / "orders" / "refund.py").write_text("a = 1\n", encoding="utf-8")
    return Workspace.create(str(tmp_path / "ws"), "run_x", str(repo))


def test_changed_files_empty_at_start(tmp_path):
    ws = _make_ws(tmp_path)
    assert ws.changed_files() == []


def test_changed_files_and_revert(tmp_path):
    ws = _make_ws(tmp_path)
    ws.write_file("orders/refund.py", "a = 2\n")
    ws.write_file("docs/new.md", "x")
    assert ws.changed_files() == ["docs/new.md", "orders/refund.py"]
    assert ws.read_changes(["docs/new.md"]) == {"docs/new.md": "x"}
    ws.revert(["docs/new.md", "orders/refund.py"])
    assert ws.changed_files() == []


def test_read_changes_deleted_returns_none(tmp_path):
    repo = tmp_path / "src"
    (repo / "orders").mkdir(parents=True)
    (repo / "orders" / "refund.py").write_text("a = 1\n", encoding="utf-8")
    ws = Workspace.create(str(tmp_path / "ws"), "run_del", str(repo))
    # delete existing file from workspace root
    (ws.root / "orders" / "refund.py").unlink()
    assert ws.read_changes(["orders/refund.py"]) == {"orders/refund.py": None}


def test_revert_new_file_deletes_it(tmp_path):
    ws = _make_ws(tmp_path)
    ws.write_file("new.txt", "hello")
    assert "new.txt" in ws.changed_files()
    ws.revert(["new.txt"])
    assert "new.txt" not in ws.changed_files()
    assert not (ws.root / "new.txt").exists()
