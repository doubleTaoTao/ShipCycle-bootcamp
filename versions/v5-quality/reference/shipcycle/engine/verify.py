"""Four gates for a code cycle: structure -> compile -> ruff -> pytest [-> contract]."""
from shipcycle.runners.workspace import Workspace


def verify_code(ws: Workspace, harness_stop: str, timeout_s: int,
                contract: dict | None = None) -> dict:
    gates: list[dict] = []

    ok = harness_stop == "completed"
    gates.append({"name": "structure", "status": "pass" if ok else "fail",
                  "detail": "" if ok else f"Harness 未正常完成：{harness_stop}"})
    if not ok:
        return {"passed": False, "gates": gates}

    for name, argv in (
        # A quick repair can keep both file size and mtime (1s precision).
        # Regenerate bytecode so pytest exercises the current workspace.
        ("compile", ["python", "-m", "compileall", "-q", "-f", "."]),
        ("ruff", ["ruff", "check", "."]),
        ("pytest", ["python", "-m", "pytest", "-q"]),
    ):
        r = ws.run(argv, timeout_s)
        passed = r.returncode == 0 and not r.timed_out
        detail = "" if passed else ("超时" if r.timed_out else r.output[-1500:])
        gates.append({"name": name, "status": "pass" if passed else "fail", "detail": detail})
        if not passed:
            return {"passed": False, "gates": gates}

    if contract:
        missing = _check_contract(ws, contract)
        if missing:
            detail = "契约错误码未在改动中出现：" + ", ".join(sorted(missing))
            gates.append({"name": "contract", "status": "fail", "detail": detail})
            return {"passed": False, "gates": gates}
        gates.append({"name": "contract", "status": "pass", "detail": ""})

    return {"passed": True, "gates": gates}


def _check_contract(ws: Workspace, contract: dict) -> list[str]:
    """Return error codes from contract that do not appear in any changed file."""
    codes = [e.get("code") for e in contract.get("errors") or [] if e.get("code")]
    if not codes:
        return []
    changed = ws.changed_files()
    if not changed:
        return codes
    combined = "\n".join(
        ws.read_changes(changed).get(f) or "" for f in changed
    )
    return [c for c in codes if c not in combined]


def failure_feedback(result: dict) -> str:
    """Text handed to the next repair cycle."""
    lines = [f"[{g['name']}] {g['detail']}" for g in result["gates"] if g["status"] == "fail"]
    return "上一轮验证失败，请只针对以下问题修复：\n" + "\n".join(lines)
