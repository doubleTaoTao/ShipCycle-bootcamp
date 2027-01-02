"""Decision after each delivery cycle. Pure function: no I/O, easy to teach and to test.

    all gates pass                         -> review   (awaiting_review)
    out of bounds / high risk              -> handoff  (handed_off)
    harness hit max_rounds/max_tokens/timeout and no repairs left -> handoff
    gates fail and repairs_used < max      -> repair   (feedback -> repairing -> executing)
    gates fail and repairs_used >= max     -> handoff
"""
from dataclasses import dataclass

# files a code cycle must never touch (real auth and policy land later)
PROTECTED_PATHS = ("migrations/", ".github/", "deploy/", "secrets")


@dataclass
class Decision:
    action: str  # review | repair | handoff
    reason: str


def touched_protected(diff: str) -> list[str]:
    hits = []
    for line in diff.splitlines():
        if line.startswith(("+++ b/", "--- a/")):
            path = line[6:]
            if any(path.startswith(p) or p in path for p in PROTECTED_PATHS):
                hits.append(path)
    return sorted(set(hits))


def decide(verify_result: dict, repairs_used: int, max_repairs: int, diff: str = "") -> Decision:
    protected = touched_protected(diff)
    if protected:
        return Decision("handoff", f"改动越界，涉及受保护路径：{', '.join(protected)}")
    if verify_result.get("passed"):
        return Decision("review", "三关验证全部通过，等待人工评审")
    failed = next((g for g in verify_result.get("gates", []) if g["status"] == "fail"), None)
    gate = failed["name"] if failed else "unknown"
    if repairs_used >= max_repairs:
        return Decision("handoff", f"{gate} 未通过，修复次数已达上限 {max_repairs}")
    return Decision("repair", f"{gate} 未通过，已修复 {repairs_used} 次 < 上限 {max_repairs}")
