"""Structure-aware markdown chunker.

Splits a document body (front matter already removed) into chunks that carry
their heading path and 1-based line numbers in the body, so a retrieval hit can
be traced back to the exact source lines.

Rules:
- Headings (# .. ######) build a stack; heading lines never enter chunk content.
- Empty sections are skipped.
- A section within max_chars is one chunk.
- Longer sections are split at blank lines (paragraphs) and packed greedily.
- Fenced code blocks (```) are never cut open: they stay whole even if longer
  than max_chars, and blank lines inside a fence do not start a new paragraph.
- A single paragraph still longer than max_chars is cut by lines with a
  character window of max_chars and overlap_chars of overlap between neighbours.
"""
import re
from dataclasses import dataclass

_HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*$")
_FENCE = re.compile(r"^\s*```")


@dataclass
class ChunkDraft:
    heading_path: str
    content: str
    line_start: int
    line_end: int


def _joined_len(lines: list[tuple[int, str]], a: int, b: int) -> int:
    return len("\n".join(text for _, text in lines[a:b + 1]))


def _units(lines: list[tuple[int, str]]) -> list[tuple[int, int]]:
    """Paragraph ranges [first, last] over `lines`; blank lines split only outside fences."""
    units: list[tuple[int, int]] = []
    start: int | None = None
    in_fence = False
    for i, (_, text) in enumerate(lines):
        fence = bool(_FENCE.match(text))
        if fence:
            in_fence = not in_fence
        if not in_fence and not fence and not text.strip():
            if start is not None:
                units.append((start, i - 1))
                start = None
            continue
        if start is None:
            start = i
    if start is not None:
        units.append((start, len(lines) - 1))
    return units


def _line_no_at(lines: list[tuple[int, str]], offsets: list[int], pos: int) -> int:
    """Map a character offset in the paragraph text back to a body line number."""
    lo, hi = 0, len(offsets) - 1
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if offsets[mid] <= pos:
            lo = mid
        else:
            hi = mid - 1
    return lines[lo][0]


def _window_split(lines: list[tuple[int, str]], a: int, b: int, max_chars: int,
                  overlap_chars: int) -> list[ChunkDraft]:
    part = lines[a:b + 1]
    text = "\n".join(t for _, t in part)
    offsets: list[int] = []
    pos = 0
    for _, t in part:
        offsets.append(pos)
        pos += len(t) + 1
    out: list[ChunkDraft] = []
    start = 0
    n = len(text)
    while start < n:
        if n - start <= max_chars:
            end = n
        else:
            limit = start + max_chars
            cut = text.rfind("\n", start, limit + 1)
            end = cut if cut > start else limit
        piece = text[start:end]
        if piece.strip():
            out.append(ChunkDraft("", piece, _line_no_at(part, offsets, start), _line_no_at(part, offsets, end - 1)))
        if end >= n:
            break
        nxt = end - overlap_chars
        if nxt <= start:
            nxt = end
        start = nxt
    return out


def _split_section(heading_path: str, lines: list[tuple[int, str]], max_chars: int,
                   overlap_chars: int) -> list[ChunkDraft]:
    units = _units(lines)
    out: list[ChunkDraft] = []

    def emit(a: int, b: int) -> None:
        content = "\n".join(t for _, t in lines[a:b + 1])
        out.append(ChunkDraft(heading_path, content, lines[a][0], lines[b][0]))

    cur: tuple[int, int] | None = None
    for u_first, u_last in units:
        unit_len = _joined_len(lines, u_first, u_last)
        is_fence = any(_FENCE.match(t) for _, t in lines[u_first:u_last + 1])
        if unit_len > max_chars:
            if cur is not None:
                emit(*cur)
                cur = None
            if is_fence:
                emit(u_first, u_last)  # never cut a fenced block open
            else:
                for c in _window_split(lines, u_first, u_last, max_chars, overlap_chars):
                    c.heading_path = heading_path
                    out.append(c)
            continue
        if cur is None:
            cur = (u_first, u_last)
        elif _joined_len(lines, cur[0], u_last) <= max_chars:
            cur = (cur[0], u_last)
        else:
            emit(*cur)
            cur = (u_first, u_last)
    if cur is not None:
        emit(*cur)
    return out


def chunk_markdown(body: str, max_chars: int = 800, overlap_chars: int = 80) -> list[ChunkDraft]:
    chunks: list[ChunkDraft] = []
    stack: list[tuple[int, str]] = []
    section: list[tuple[int, str]] = []
    in_fence = False

    def flush() -> None:
        if not section:
            return
        first, last = 0, len(section) - 1
        while first <= last and not section[first][1].strip():
            first += 1
        while last >= first and not section[last][1].strip():
            last -= 1
        if first > last:
            return
        path = " > ".join(t for _, t in stack)
        lines = section[first:last + 1]
        content = "\n".join(t for _, t in lines)
        if len(content) <= max_chars:
            chunks.append(ChunkDraft(path, content, lines[0][0], lines[-1][0]))
        else:
            chunks.extend(_split_section(path, lines, max_chars, overlap_chars))

    for lineno, text in enumerate(body.split("\n"), start=1):
        fence = bool(_FENCE.match(text))
        if fence:
            in_fence = not in_fence
            section.append((lineno, text))
            continue
        m = None if in_fence else _HEADING.match(text)
        if m:
            flush()
            level = len(m.group(1))
            while stack and stack[-1][0] >= level:
                stack.pop()
            stack.append((level, m.group(2)))
            section = []
        else:
            section.append((lineno, text))
    flush()
    return chunks
