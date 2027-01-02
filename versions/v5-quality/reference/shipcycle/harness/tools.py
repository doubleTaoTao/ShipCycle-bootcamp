"""Tools a code run may call. Each tool: OpenAI-style schema + handler(workspace, args) -> str."""
from collections.abc import Callable
from dataclasses import dataclass

from shipcycle.runners.workspace import Workspace


@dataclass
class ToolSpec:
    name: str
    description: str
    parameters: dict
    handler: Callable[[Workspace, dict], str]

    def schema(self) -> dict:
        return {"type": "function", "function": {
            "name": self.name, "description": self.description, "parameters": self.parameters}}


def _obj(props: dict, required: list[str]) -> dict:
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


def make_code_tools(command_timeout_s: int) -> dict[str, ToolSpec]:
    def list_files(ws: Workspace, _a: dict) -> str:
        return "\n".join(ws.list_files())

    def read_file(ws: Workspace, a: dict) -> str:
        return ws.read_file(a["path"])

    def write_file(ws: Workspace, a: dict) -> str:
        n = ws.write_file(a["path"], a["content"])
        return f"wrote {n} chars to {a['path']}"

    def run_command(ws: Workspace, a: dict) -> str:
        r = ws.run(a["argv"], command_timeout_s)
        head = "TIMEOUT" if r.timed_out else f"exit={r.returncode}"
        return f"{head}\n{r.output}"

    specs = [
        ToolSpec("list_files", "列出仓库中的全部文件路径", _obj({}, []), list_files),
        ToolSpec("read_file", "读取仓库内一个文件的内容",
                 _obj({"path": {"type": "string", "description": "相对仓库根目录的路径"}}, ["path"]), read_file),
        ToolSpec("write_file", "用完整内容覆盖写入一个文件",
                 _obj({"path": {"type": "string"}, "content": {"type": "string"}}, ["path", "content"]), write_file),
        ToolSpec("run_command", "在仓库内执行白名单命令：ruff check / pytest / python -m pytest",
                 _obj({"argv": {"type": "array", "items": {"type": "string"}}}, ["argv"]), run_command),
    ]
    return {s.name: s for s in specs}
