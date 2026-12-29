# ShipCycle v3.0 · 需求看板

> **作者本人**（GitHub 账号 doubleTaoTao）可自行开展付费培训等商业活动，并可另行授权。**获作者授权的个人或组织**可在授权范围内使用本项目。除非作者另有明确约定，仍须标注出处。
>
> **其他使用者**仅限个人非商业自学，须保留 [ShipCycle](https://github.com/doubleTaoTao/ShipCycle-bootcamp) 项目名称和原仓库链接。署名不代表获得商用或再分发许可。详见[个人学习许可](../../LICENSE)。

在 v2.0 基础上新增按「该谁动手」组织的需求看板、统一的工作台外壳，以及交付生命周期状态机：等待人工不再是终态，澄清采纳、规格确认、代码批准/打回与人工接管都有明确出口。

- `reference/`：完整参考实现（截至本版本）
- `design/board/`：需求看板改版的可点击 HTML 原型（明暗主题）

## 本版本新增能力

- **需求看板**：`GET /api/v1/projects/{key}/board` 返回 `summary` 与 `items[]`，栏位（decision / working / review / delivery）由纯函数 `shipcycle/domain/board.py::derive` 推导；信号条、下一步提示、筛选写入 URL、列表视图、快速查看抽屉、新建需求弹窗。
- **工作台外壳**：232px 文字侧栏（可收起为 64px），顶栏身份菜单；研发助理 / 知识库列表迁入页内；需求详情顶部 8 节点交付路径与下一步条；规格包列表改用项目级接口 `GET /api/v1/projects/{key}/specs`。
- **交付生命周期状态机**：Run 仍为 10 个取值，`awaiting_review` / `handed_off` 成为等待人工的状态，真正终态只剩 `succeeded` / `failed` / `cancelled`；澄清采纳、规格确认、代码批准后进入 `succeeded`；代码评审新增批准 / 打回接口，批准后需求可进入 `done`；人工接管（resume / retry / terminate）在运行详情弹窗内完成。
- **需求转移**：`shipcycle/domain/requirement.py` 定义需求状态合法转移。

## 运行

```bash
cd versions/v3-board/reference
python -m venv .venv && . .venv/Scripts/activate     # Ubuntu: . .venv/bin/activate
pip install -e ".[dev]"
make test
```

本地联调（SQLite + Fake 模型 + Fake 向量）：

```bash
export PROVIDER=fake RUN_MODE=inline EMBEDDING_PROVIDER=fake DATABASE_URL=sqlite:///./.dev.db
python -m alembic upgrade head && python -m shipcycle.seed
python -m uvicorn shipcycle.main:app --host 127.0.0.1 --port 8000
cd web && npx vite --host 127.0.0.1 --port 5173
```

Docker Compose：`cd versions/v3-board/reference && cp .env.example .env && docker compose up -d --build`。

## 运行测试

离线测试不需要任何 API Key（SQLite + FakeProvider + FakeEmbedding）：

```bash
make test        # 或在 reference 目录下：
PROVIDER=fake RUN_MODE=inline EMBEDDING_PROVIDER=fake DATABASE_URL=sqlite:///./.test.db PYTHONIOENCODING=utf-8 \
  python -m pytest -q tests/acceptance tests/unit
```

## 目录导览

`reference/shipcycle/` 新增与重点：

| 路径 | 管什么 |
|---|---|
| `domain/board.py` | 看板栏位与下一步推导（纯函数 `derive()` / `summarize()`），建议从这里读起 |
| `domain/requirement.py` | 需求状态与合法转移 |
| `api/routers/board.py` | 项目看板接口 |
| `engine/states.py`、`engine/executor.py` | 等待人工不再当作终态；澄清 / 规格 / 代码评审的出口 |
| `api/routers/runs.py` | approve / reject / resume / retry 与运行详情 |

`reference/web/src/`：`pages/Board.tsx` 与 `board.css` 是看板页，`shell.tsx` 是 232px 文字侧栏外壳，`ui.tsx` 里有 `SignalBar`、`NextBadge`、`DeliveryPath`、`SideSheet`、`Modal`。

## 相对 v2.0 的改动

仅统计 `reference/` 内受版本控制的文件：新增 11 个，修改 26 个。

新增：

- `shipcycle/domain/board.py`、`shipcycle/domain/requirement.py`、`shipcycle/api/routers/board.py`
- `web/src/board.css`、`web/src/pages/Board.tsx`
- 测试：`tests/acceptance/{test_board,test_handoff,test_review}.py`、`tests/unit/{test_board,test_requirement,test_states}.py`

修改：`shipcycle/engine/{states,executor,events}.py`、`shipcycle/api/routers/{requirements,runs,specs}.py`、`shipcycle/domain/spec.py`、`shipcycle/runners/workspace.py`、`tests/acceptance/{test_runs,test_workflow}.py`、`web/src/*` 等。完整清单可用 `git diff v2.0:versions/v2-knowledge/reference main:versions/v3-board/reference` 查看。

架构说明见 [docs/architecture-v3.html](../../docs/architecture-v3.html)，前端规范见 [docs/ui-spec.md](../../docs/ui-spec.md)。
