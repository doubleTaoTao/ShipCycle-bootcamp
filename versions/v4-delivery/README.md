# ShipCycle v4.0 · 代码交付循环

> **作者本人**（GitHub 账号 doubleTaoTao）可自行开展付费培训等商业活动，并可另行授权。**获作者授权的个人或组织**可在授权范围内使用本项目。除非作者另有明确约定，仍须标注出处。
>
> **其他使用者**仅限个人非商业自学，须保留 [ShipCycle](https://github.com/doubleTaoTao/ShipCycle-bootcamp) 项目名称和原仓库链接。署名不代表获得商用或再分发许可。详见[个人学习许可](../../LICENSE)。

在 v3.0 基础上接入统一 Runner 接口与 CliExecutor（dsh / Codex 两条 CLI 主线）、GitProvider（fake / gitea）、CI 质量门禁与 webhook 回传，以及代码变更记录与回滚点。

- `reference/`：完整参考实现（截至本版本）
- `design/board/`：需求看板改版原型（含 v4 新增：创建代码任务弹窗、运行详情变更区、看板 CI 标记）

## 本版本新增能力

- **统一 Runner 接口**：`HarnessRunner` 与 `CliExecutor` 实现同一 `run_code(ctx, ws) → RunArtifact` 签名；调用方不感知底层；弹窗只选 Runner，GitProvider 跟随 `GIT_PROVIDER` 配置。
- **CliExecutor** 通过 stdin 传入任务，从 JSONL 读取结果和用量。支持 Windows 路径、总超时与无输出超时。进程错误会在首轮转人工，代码检查失败仍按原有策略修复。
- **GitProvider**：`fake`（离线，无依赖）与 `gitea` 两种实现；Runner 返回后自动建分支 `ai/run-{number}`、原子提交、开 PR，`pr_url` / `head_sha` 写回运行记录。
- **CI 质量门禁**：`CI_PROVIDER=local` 时本地关卡即结论（默认，离线与 v3 行为一致）；`fake` 时 `inject_ci(run_id, conclusion, failed_steps)` 注入；`gitea` 时 Gitea Actions webhook 回传 `POST /api/v1/hooks/ci`。失败进修复循环，全绿后进 `awaiting_review`。
- **变更记录与回滚点**：`code_changes` 表存 commit hash、影响文件、patch、diff_url；前端展示 CI 状态胶囊、文件清单、按文件折叠的 diff、回滚点命令。平台不执行 revert，只展示命令。
- **变更边界守卫**：`run.input.scope` 存允许路径前缀；越界改动在验证前回滚并记录 `code.boundary_reverted` 事件，运行继续。

## 运行

```bash
cd versions/v4-delivery/reference
python -m venv .venv && .venv/Scripts/activate   # Ubuntu: . .venv/bin/activate
pip install -e ".[dev]"
```

本地联调（SQLite + Fake 模型 + Fake 向量 + Fake Git）：

```bash
export PROVIDER=fake RUN_MODE=inline EMBEDDING_PROVIDER=fake GIT_PROVIDER=fake \
  DATABASE_URL=sqlite:///./.dev.db \
  KNOWLEDGE_DIR=../../../shared/knowledge WORKSPACES_DIR=./data/workspaces \
  SAMPLE_REPO_DIR=../../../shared/sample-repo
.venv/Scripts/python -m alembic upgrade head && .venv/Scripts/python -m shipcycle.seed
.venv/Scripts/python -m uvicorn shipcycle.main:app --host 127.0.0.1 --port 8000
cd web && npx vite --host 127.0.0.1 --port 5173
```

Docker Compose（无 Gitea）：

```bash
cp .env.example .env   # 编辑 .env，至少填 POSTGRES_PASSWORD
docker compose up -d --build
```

### Docker worker 与 Windows worker 并行执行

```mermaid
flowchart LR
  api["FastAPI 分派任务"] --> a[["Redis · runs"]]
  api --> b[["Redis · cli-runs"]]
  a --> d["Docker worker<br/>对话、规格、Harness 等"]
  b --> w["Windows worker<br/>DSH / Codex"]
  d --> db[("PostgreSQL<br/>运行记录")]
  w --> db
```

`RUN_MODE=queue` 时，每个任务只进入一条队列。两个 worker 可并行处理不同任务，各自维护工作区，共享运行记录。CLI 执行期间，Windows worker 每 2 秒检查一次运行状态。用户取消后，worker 会终止该任务的进程树，继续处理下一条任务。

### 启动 Windows CLI worker

Docker 镜像没有安装 dsh 或 Codex。Windows worker 停止时，新的 CLI 任务会留在 `ready`，普通任务仍可执行。重启 Docker 后也要确认主机 worker 在线。

从 `versions/v4-delivery/reference` 目录启动。先按上文安装虚拟环境、启动 Compose。Windows 的 `.env` 需要使用本机可访问的配置，Compose 会为容器覆盖数据库、Redis 和工作区路径。下列命令适用于本地 Compose 的默认端口和数据库名。已配置 `DATABASE_URL` 时，请确认它指向同一套 PostgreSQL。未配置时，设置环境变量 `DB_PASSWORD` 与 Compose 的 `POSTGRES_PASSWORD` 一致。

```powershell
$env:GITEA_URL = "http://127.0.0.1:3000"
$env:RUN_MODE = "queue"
$env:REDIS_URL = "redis://127.0.0.1:6379/0"
$env:SAMPLE_REPO_DIR = (Resolve-Path ../../../shared/sample-repo).Path
$env:WORKSPACES_DIR = "./data/workspaces"
$env:PYTHONIOENCODING = "utf-8"
.\.venv\Scripts\rq.exe worker cli-runs --url $env:REDIS_URL --worker-class rq.SimpleWorker
```

- **DSH** 使用独立的 `DSH_HOME`。设置 `DEEPSEEK_API_KEY`。路径含空格时可以直接填完整的 `CLI_DSH_BIN`，例如 `D:/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd`。平台的 `DEEPSEEK_BASE_URL` 用于 Chat Completions。将 `CLI_DSH_BASE_URL` 留空即可使用 DSH 默认的 Messages 地址。自定义网关需提供 Messages 兼容根地址。
- **Codex** 默认使用 worker 账户的 Codex 登录和配置。自定义模型服务如要求 `OPENAI_API_KEY`，请确认启动 worker 的进程环境包含该变量及匹配的 `CODEX_HOME` 和服务地址。设置 `CLI_CODEX_API_KEY` 会改为每次运行使用独立目录，不继承个人模型配置。执行器不读取登录文件。
- **验证** 在已确认规格的需求上选择 CLI 创建代码任务。检查运行详情中的 Runner、变更文件、关卡和 CI。重试会保留原 Runner。若使用本地 Gitea，保留人工评审步骤。修改配置或代码后请重启对应的 worker 或 API，Compose 只读挂载源码，不会自动重新加载进程。

## 运行测试

离线测试不需要任何 API Key（SQLite + FakeProvider + FakeEmbedding + FakeGit）：

```bash
PROVIDER=fake RUN_MODE=inline EMBEDDING_PROVIDER=fake GIT_PROVIDER=fake \
  DATABASE_URL=sqlite:///./.test.db PYTHONIOENCODING=utf-8 \
  .venv/Scripts/python -m pytest -q -p no:cacheprovider tests
```

离线测试固定使用 FakeEmbedding 的校准阈值 0.20 和本地 CI，避免开发环境的 `.env` 干扰结果。

## 目录导览

`reference/shipcycle/` 新增与重点：

| 路径 | 管什么 |
|---|---|
| `engine/runner.py` | `Runner` Protocol、`CodeContext`、`RunArtifact`、`HarnessRunner`、`get_runner` |
| `engine/cli_executor.py` | dsh / Codex 子进程驱动，JSONL 事件解析 |
| `worker/dispatch.py` | 按运行种类和 Runner 分派工作队列 |
| `engine/git_provider.py` | `GitProvider` Protocol、`FakeGitProvider`、`GiteaProvider` |
| `engine/delivery.py` | `publish_changes`、PR 与 `code_changes` 落盘 |
| `engine/ci.py` | `verify_ci`、`apply_ci_result`、`inject_ci`（FakeCI） |
| `api/routers/hooks.py` | `POST /api/v1/hooks/ci` |
| `api/routers/changes.py` | `GET /runs/{id}/diff`、`GET /runs/{id}/changes` |
| `api/routers/code_tasks.py` | `POST /requirements/{id}/code-tasks` |
| `domain/scope.py` | `analyze_scope`、`build_code_task`（纯函数，可单测） |
| `store/tables_code.py` | `code_changes` 表定义 |
| `migrations/versions/003_code_delivery.py` | Alembic 迁移：`code_changes` 表与 `runs` 新列 |

`reference/web/src/pages/`：
- `Requirements.tsx`：「创建代码任务」弹窗（Runner 选择）
- `RunDetail.tsx`：「变更」区（CI 胶囊、文件清单、diff 折叠、回滚点卡片）
- `Board.tsx`：看板卡片 CI 标记

## 相对 v3.0 的改动

仅统计 `reference/` 内受版本控制的文件：新增 15 个，修改 24 个。

新增：

- `shipcycle/runners/__init__.py`、`runners/providers/__init__.py`、`runners/providers/harness_runner.py`、`runners/providers/cli_executor.py`、`runners/providers/fake_cli.py`
- `shipcycle/engine/git_provider.py`、`engine/publish.py`、`engine/ci.py`、`engine/scope.py`（`domain/scope.py` 委托）
- `shipcycle/domain/scope.py`
- `shipcycle/api/routers/hooks.py`、`api/routers/changes.py`、`api/routers/code_tasks.py`
- `shipcycle/store/tables_code.py`
- `migrations/versions/003_code_delivery.py`

修改（要点）：`shipcycle/engine/executor.py`（Runner 路由、变更边界守卫、CI 分支）、`engine/verify.py`（compile / contract 关）、`main.py`（挂载新路由）、`config.py`（git/CI 配置项）、`store/tables.py`（runs 新列）、`web/src/pages/Requirements.tsx`、`RunDetail.tsx`、`Board.tsx`、`web/src/api.ts`。

## Gitea 联调

在离线验收全部通过后，可进行真实 Gitea 联调。

**1. 启动 Gitea + act_runner + CI 镜像**

```bash
cp .env.example .env   # 编辑：填 POSTGRES_PASSWORD、DEEPSEEK_API_KEY、CI_HOOK_TOKEN
docker compose --profile gitea up -d --build
```

**2. 一键初始化**

```bash
bash deploy/gitea/bootstrap.sh
```

脚本幂等，自动完成：管理员 `beichen`（口令写入 `.env` 的 `GITEA_ADMIN_SECRET`）、API token（`GITEA_TOKEN`）、仓库 `beichen/sample-repo`（从 `shared/sample-repo` + `.gitea/workflows/ci.yml` 播种）、Actions secret `CI_HOOK_TOKEN`、runner 注册 token（`GITEA_RUNNER_TOKEN`）。密钥只写 `.env`，不打印。

**3. 切换 provider 并重启**

```bash
# .env 中确认：
GIT_PROVIDER=gitea
CI_PROVIDER=gitea
```

```bash
docker compose --profile gitea up -d
```

创建代码任务 → 确认规格包后在工作台发起代码运行 → 运行结束后 Gitea 出现分支与 PR → Actions 触发 → 回调平台 → 运行进 `awaiting_review` → 批准后需求进入「已交付」。

架构说明见 [docs/architecture-v4.html](../../docs/architecture-v4.html)（总览及执行器 / Git / CI 三份分册），前端规范见 [docs/ui-spec.md](../../docs/ui-spec.md)。
