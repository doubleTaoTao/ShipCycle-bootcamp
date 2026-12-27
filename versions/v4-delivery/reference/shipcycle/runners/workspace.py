"""Per-run isolated workspace: a copy of the sample repo, path-confined, whitelisted commands."""
import difflib
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

# argv prefixes allowed to run inside a workspace (real auth and policy land later)
COMMAND_WHITELIST: tuple[tuple[str, ...], ...] = (
    ("ruff", "check"),
    ("pytest",),
    ("python", "-m", "pytest"),
    ("python", "-m", "compileall"),
)
_IGNORE = shutil.ignore_patterns(".git", "__pycache__", ".pytest_cache", ".ruff_cache", ".venv")


class WorkspaceError(RuntimeError):
    pass


@dataclass
class CommandResult:
    argv: list[str]
    returncode: int
    output: str
    timed_out: bool = False


class Workspace:
    def __init__(self, root: Path, baseline: Path):
        self.root = root.resolve()
        self.baseline = baseline.resolve()  # pristine copy used for diffs

    @classmethod
    def create(cls, workspaces_dir: str, run_id: str, sample_repo: str) -> "Workspace":
        base = Path(workspaces_dir) / run_id
        src = Path(sample_repo)
        if not src.is_dir():
            raise WorkspaceError(f"示例仓库不存在：{src}")
        if base.exists():
            shutil.rmtree(base)
        shutil.copytree(src, base / "baseline", ignore=_IGNORE)
        shutil.copytree(src, base / "repo", ignore=_IGNORE)
        return cls(base / "repo", base / "baseline")

    @classmethod
    def open_existing(cls, workspaces_dir: str, run_id: str) -> "Workspace | None":
        """打回或续跑时复用已有工作区，避免把上一轮改动清掉。"""
        base = Path(workspaces_dir) / run_id
        repo, baseline = base / "repo", base / "baseline"
        if repo.is_dir() and baseline.is_dir():
            return cls(repo, baseline)
        return None

    def _resolve(self, rel: str) -> Path:
        p = (self.root / rel).resolve()
        if p != self.root and self.root not in p.parents:
            raise WorkspaceError(f"路径越界：{rel}")
        return p

    def read_file(self, rel: str, limit: int = 20000) -> str:
        p = self._resolve(rel)
        if not p.is_file():
            raise WorkspaceError(f"文件不存在：{rel}")
        return p.read_text(encoding="utf-8")[:limit]

    def write_file(self, rel: str, content: str) -> int:
        p = self._resolve(rel)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding="utf-8")
        return len(content)

    def list_files(self) -> list[str]:
        return sorted(str(p.relative_to(self.root)).replace("\\", "/")
                      for p in self.root.rglob("*") if p.is_file())

    @staticmethod
    def is_allowed(argv: list[str]) -> bool:
        return any(tuple(argv[: len(w)]) == w for w in COMMAND_WHITELIST)

    @staticmethod
    def _resolve_argv(argv: list[str]) -> list[str]:
        """Run whitelisted tools with the current interpreter so PATH differences don't matter."""
        if argv[0] == "python":
            return [sys.executable, *argv[1:]]
        return [sys.executable, "-m", *argv]  # ruff / pytest

    def run(self, argv: list[str], timeout_s: int) -> CommandResult:
        if not self.is_allowed(argv):
            raise WorkspaceError(f"命令不在白名单：{' '.join(argv)}")
        try:
            cp = subprocess.run(self._resolve_argv(argv), cwd=self.root, capture_output=True, text=True, check=False,
                                timeout=timeout_s, env=_sandbox_env())
        except subprocess.TimeoutExpired as e:
            out = (e.stdout or "") if isinstance(e.stdout, str) else ""
            return CommandResult(argv, -1, out[-4000:], timed_out=True)
        except FileNotFoundError:
            return CommandResult(argv, 127, f"未找到命令：{argv[0]}")
        return CommandResult(argv, cp.returncode, (cp.stdout + cp.stderr)[-4000:])

    _SKIP = ("__pycache__", ".pytest_cache", ".ruff_cache")

    def changed_files(self) -> list[str]:
        """Relative paths (/ separator) of files added or modified vs baseline, sorted."""
        root_files = {str(p.relative_to(self.root)).replace("\\", "/")
                      for p in self.root.rglob("*") if p.is_file()
                      if not any(s in p.parts for s in self._SKIP)}
        base_files = {str(p.relative_to(self.baseline)).replace("\\", "/")
                      for p in self.baseline.rglob("*") if p.is_file()
                      if not any(s in p.parts for s in self._SKIP)}
        changed: list[str] = []
        for rel in sorted(root_files):
            if rel not in base_files:
                changed.append(rel)
            elif (self.root / rel).read_bytes() != (self.baseline / rel).read_bytes():
                changed.append(rel)
        return changed

    def revert(self, paths: list[str]) -> None:
        """Restore paths from baseline; delete those that have no baseline counterpart."""
        for rel in paths:
            src = self.baseline / rel
            dst = self.root / rel
            if src.is_file():
                dst.parent.mkdir(parents=True, exist_ok=True)
                import shutil as _shutil
                _shutil.copy2(src, dst)
            elif dst.exists():
                dst.unlink()

    def read_changes(self, paths: list[str]) -> dict[str, str | None]:
        """Return file content for each path; None if the file was deleted from workspace."""
        result: dict[str, str | None] = {}
        for rel in paths:
            p = self.root / rel
            result[rel] = p.read_text(encoding="utf-8") if p.is_file() else None
        return result

    def diff(self) -> str:
        chunks: list[str] = []
        names = {str(p.relative_to(d)) for d in (self.root, self.baseline) for p in d.rglob("*") if p.is_file()}
        for rel in sorted(names):
            if "__pycache__" in rel or ".pytest_cache" in rel or ".ruff_cache" in rel:
                continue
            a, b = self.baseline / rel, self.root / rel
            old = a.read_text(encoding="utf-8").splitlines(keepends=True) if a.is_file() else []
            new = b.read_text(encoding="utf-8").splitlines(keepends=True) if b.is_file() else []
            if old != new:
                chunks.extend(difflib.unified_diff(old, new, f"a/{rel}", f"b/{rel}"))
        return "".join(chunks)


# OS-level variables a Python subprocess needs (Windows fails Winsock init without SYSTEMROOT).
# Anything else, notably model keys and DB settings, never reaches the workspace.
_ENV_ALLOWLIST = ("PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP",
                  "HOME", "USERPROFILE", "LANG", "LC_ALL")


def _sandbox_env() -> dict[str, str]:
    import os
    env = {k: os.environ[k] for k in _ENV_ALLOWLIST if k in os.environ}
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["PYTEST_DISABLE_PLUGIN_AUTOLOAD"] = "1"  # keep platform-venv plugins out of repo tests
    return env
