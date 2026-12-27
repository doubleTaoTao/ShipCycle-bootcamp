"""Three gates for a code cycle: structure -> ruff -> pytest. Stops at the first failing gate."""
from shipcycle.runners.workspace import Workspace


def verify_code(ws: Workspace, harness_stop: str, timeout_s: int) -> dict:
    gates: list[dict] = []

    ok = harness_stop == "completed"
    gates.append({"name": "structure", "status": "pass" if ok else "fail",
                  "detail": "" if ok else f"Harness 未正常完成：{harness_stop}"})
    if not ok:
        return {"passed": False, "gates": gates}

    for name, argv in (("ruff", ["ruff", "check", "."]), ("pytest", ["python", "-m", "pytest", "-q"])):
        r = ws.run(argv, timeout_s)
        passed = r.returncode == 0 and not r.timed_out
        detail = "" if passed else ("超时" if r.timed_out else r.output[-1500:])
        gates.append({"name": name, "status": "pass" if passed else "fail", "detail": detail})
        if not passed:
            return {"passed": False, "gates": gates}
    return {"passed": True, "gates": gates}


def failure_feedback(result: dict) -> str:
    """Text handed to the next repair cycle."""
    lines = [f"[{g['name']}] {g['detail']}" for g in result["gates"] if g["status"] == "fail"]
    return "上一轮验证失败，请只针对以下问题修复：\n" + "\n".join(lines)
