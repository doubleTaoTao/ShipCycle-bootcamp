"""Scope analysis: derive change boundaries from a confirmed spec (Task 3)."""
from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass
class ScopeReport:
    matched: list[str]
    allowed_paths: list[str]
    gaps: list[str]


_PATH_RE = re.compile(r"[\w./-]+\.py")


def _repo_dirs(repo_files: list[str], matched: list[str]) -> list[str]:
    """Directory prefixes (with trailing /) of matched files; root files keep their own name."""
    out: list[str] = []
    for f in matched:
        if "/" in f:
            out.append(f.rsplit("/", 1)[0] + "/")
        else:
            out.append(f)
    return sorted(set(out))


def analyze_scope(spec_content: dict, repo_files: list[str]) -> ScopeReport:
    """Derive which repo files a spec touches; report gaps when nothing matches."""
    matched: set[str] = set()
    gaps: list[str] = []

    files = set(repo_files)

    # 1. explicit .py paths mentioned in tasks / contract summary
    haystack_parts: list[str] = []
    contract = spec_content.get("contract") or {}
    summary = contract.get("summary") or ""
    if isinstance(summary, str):
        haystack_parts.append(summary)
    for t in spec_content.get("tasks") or []:
        if isinstance(t, str):
            haystack_parts.append(t)
    for path in sorted({m for part in haystack_parts for m in _PATH_RE.findall(part)}):
        if path in files:
            matched.add(path)
        else:
            gaps.append(f"{path} 不存在")

    # 2. resource names from the contract path
    path = contract.get("path") or ""
    segments: list[str] = []
    for seg in path.removeprefix("/api/v1").strip("/").split("/"):
        if not seg or seg.startswith("{"):
            continue
        segments.append(seg)
        if seg.endswith("s"):
            segments.append(seg[:-1])
    for f in repo_files:
        stem = f.rsplit("/", 1)[-1].rsplit(".", 1)[0]
        bare = stem.removeprefix("test_")
        if bare in segments:
            matched.add(f)

    matched_sorted = sorted(matched)
    if not matched_sorted and not gaps:
        gaps.append("无法从规格定位到任何文件")
    return ScopeReport(matched_sorted, _repo_dirs(repo_files, matched_sorted), gaps)


def build_code_task(spec_content: dict, requirement_title: str) -> str:
    """Assemble the natural-language code task handed to the runner."""
    lines: list[str] = [f"需求：{requirement_title}"]

    story = spec_content.get("user_story")
    if story:
        lines.append(f"用户故事：{story}")

    criteria = spec_content.get("acceptance_criteria") or []
    if criteria:
        lines.append("验收标准：")
        lines.extend(f"- {c}" for c in criteria)

    contract = spec_content.get("contract") or {}
    if contract.get("path"):
        method = contract.get("method", "")
        lines.append(f"接口契约：{method} {contract['path']}".strip())
        errors = [e.get("code") for e in contract.get("errors") or [] if e.get("code")]
        if errors:
            lines.append("错误码：" + "、".join(errors))

    tasks = spec_content.get("tasks") or []
    if tasks:
        lines.append("任务：")
        lines.extend(f"- {t}" for t in tasks)

    lines.append("只修改与上述任务相关的文件，并补齐对应测试。")
    return "\n".join(lines)
