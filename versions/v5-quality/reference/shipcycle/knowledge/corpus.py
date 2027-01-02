"""Read the markdown corpus under KNOWLEDGE_DIR: front matter + body per file, keyed by project."""
from dataclasses import dataclass
from pathlib import Path

REQUIRED = ("slug", "title", "doc_type", "version", "status", "min_role")


@dataclass
class CorpusDoc:
    slug: str
    title: str
    doc_type: str
    version: str
    status: str
    min_role: str
    source_uri: str
    content: str


def parse_front_matter(text: str) -> tuple[dict[str, str], str]:
    """Parse the simple `key: value` front matter block. Returns (meta, body); body starts at line 1."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = text.split("\n")
    if not lines or lines[0].strip() != "---":
        return {}, text
    meta: dict[str, str] = {}
    end: int | None = None
    for i in range(1, len(lines)):
        line = lines[i]
        if line.strip() == "---":
            end = i
            break
        if ":" in line:
            key, value = line.split(":", 1)
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            meta[key.strip()] = value
    if end is None:
        return {}, text
    body = "\n".join(lines[end + 1:]).lstrip("\n")
    return meta, body


def load_corpus(knowledge_dir: str) -> list[tuple[str, CorpusDoc]]:
    root = Path(knowledge_dir)
    out: list[tuple[str, CorpusDoc]] = []
    if not root.is_dir():
        return out
    for project_dir in sorted(root.iterdir()):
        if not project_dir.is_dir() or project_dir.name.startswith(".") or project_dir.name == "eval":
            continue
        for path in sorted(project_dir.glob("*.md")):
            meta, body = parse_front_matter(path.read_text(encoding="utf-8"))
            missing = [k for k in REQUIRED if not meta.get(k)]
            if missing:
                raise ValueError(f"{path.name} 缺少 front matter 字段：{', '.join(missing)}")
            out.append((project_dir.name.upper(), CorpusDoc(
                slug=meta["slug"], title=meta["title"], doc_type=meta["doc_type"], version=meta["version"],
                status=meta["status"], min_role=meta["min_role"], source_uri=meta.get("source_uri", ""),
                content=body)))
    return out
