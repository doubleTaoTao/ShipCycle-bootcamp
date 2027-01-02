"""需求状态转移：只允许沿交付路径向前走一步。"""

ALLOWED = {("pending", "clarified"), ("clarified", "active"), ("active", "done")}


def advance(req, dst: str) -> None:
    if (req.status, dst) not in ALLOWED:
        raise ValueError(f"不允许的需求转移：{req.status} → {dst}")
    req.status = dst
