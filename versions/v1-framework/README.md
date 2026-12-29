# ShipCycle v1.0 · 框架搭建

> **作者本人**（GitHub 账号 doubleTaoTao）可自行开展付费培训等商业活动，并可另行授权。**获作者授权的个人或组织**可在授权范围内使用本项目。除非作者另有明确约定，仍须标注出处。
>
> **其他使用者**仅限个人非商业自学，须保留 [ShipCycle](https://github.com/doubleTaoTao/ShipCycle-bootcamp) 项目名称和原仓库链接。署名不代表获得商用或再分发许可。详见[个人学习许可](../../LICENSE)。

平台骨架：项目、需求、运行领域模型，成员校验，最小 Harness，交付循环状态机，研发助理，以及 DeepSeek API 路线的端到端打通。

- `reference/`：完整参考实现（FastAPI + SQLAlchemy + Alembic + React/Vite）
- `design/`：可点击 HTML 原型（5 页，明暗主题）

## 本版本能力

- **项目与需求**：项目 PAY / MALL / LOG，开发身份 `X-Dev-User`（henry / daniel / oliver / guest），成员校验。
- **运行（Run）**：聊天、澄清、代码任务都是运行；模型调用、工具调用、事件挂在 `run_id` 与 `trace_id` 上。
- **Harness 层**（`shipcycle/harness`）：模型 → `pre_tool` 拦截 → 执行工具 → `post_tool` 回填 → 模型，按无工具调用 / 轮数 / Token / 超时停止；4 个工具：`list_files`、`read_file`、`write_file`、`run_command`。
- **交付循环**（`shipcycle/engine`）：执行 → 验证（结构 · ruff · pytest）→ 反馈 → 限次修复；修复用尽、越界或触及受保护路径时转人工，AI 不能自行合并或发布。
- **研发助理**：聊天式工作入口，登记需求、澄清需求、发起运行。
- **可替换**：模型经 Provider Adapter 接入（DeepSeek），执行器经 Runner 接口接入（内置 Harness）。

## 运行

### 方式 A：Docker Compose

要求：Ubuntu 22.04/24.04 + Docker Engine，或 Windows 11 + Docker Desktop（WSL2 后端）。项目放在纯英文路径下。

```bash
cd versions/v1-framework/reference
cp .env.example .env      # 填写 DEEPSEEK_API_KEY 与 POSTGRES_PASSWORD，.env 不入库
docker compose up -d --build
```

工作台 http://localhost:5173，API http://localhost:8000/api/v1/health。右上角可切换开发身份，切到 "Guest" 可看到非成员被拒绝。

### 方式 B：本机直跑（无需 Docker）

Ubuntu：

```bash
cd versions/v1-framework/reference
python3 -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env      # 填写 DEEPSEEK_API_KEY
make test                 # SQLite + inline 模式，离线
```

Windows（Git Bash）：

```bash
cd versions/v1-framework/reference
python -m venv .venv && . .venv/Scripts/activate
pip install -e ".[dev]"
cp .env.example .env      # 填写 DEEPSEEK_API_KEY

# 离线测试（FakeProvider，不消耗 API 额度）
PROVIDER=fake RUN_MODE=inline DATABASE_URL=sqlite:///./.test.db \
  PYTHONIOENCODING=utf-8 python -m pytest -q tests/acceptance

# 本地联调（需填写真实 Key）
DATABASE_URL=sqlite:///./.dev.db RUN_MODE=inline \
  python -m alembic upgrade head && python -m shipcycle.seed
python -m uvicorn shipcycle.main:app --host 127.0.0.1 --port 8000
cd web && npx vite --host 127.0.0.1 --port 5173
```

验证联通：

```bash
curl http://127.0.0.1:8000/api/v1/health
# {"status":"ok","provider":"deepseek","run_mode":"inline"}

curl http://127.0.0.1:8000/api/v1/projects -H "X-Dev-User: henry"
# 返回 PAY / MALL / LOG 三个项目
```

## 运行测试

离线测试不需要 API Key（FakeProvider + SQLite）：

```bash
PROVIDER=fake RUN_MODE=inline DATABASE_URL=sqlite:///./.test.db PYTHONIOENCODING=utf-8 \
  python -m pytest -q tests/acceptance
```

## 目录导览

`reference/shipcycle/`：

| 路径 | 管什么 |
|---|---|
| `engine/states.py` | Run 的 10 个状态与合法转移，建议从这里读起 |
| `engine/executor.py`、`engine/cycle.py` | 交付循环：执行 → 验证 → 反馈 → 限次修复、转人工判断 |
| `engine/verify.py` | 三关验证（结构 · ruff · pytest） |
| `harness/loop.py`、`harness/tools.py` | 最小 Harness 工具循环与 4 个工具 |
| `runners/providers/` | 模型 Provider 适配器（DeepSeek / Fake） |
| `api/routers/` | 项目、需求、运行、会话路由与 SSE 事件 |
| `store/` | SQLAlchemy 表与数据库连接 |

`reference/web/src/`：`pages/` 是工作台页面，`shell.tsx` 是外壳与导航，`ui.tsx` 是通用组件，`api.ts` 是请求封装。

架构说明见 [docs/architecture-v1.html](../../docs/architecture-v1.html)。
