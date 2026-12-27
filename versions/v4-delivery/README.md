# ShipCycle v4.0 · 代码交付循环

在 v3.0 基础上接入统一 Runner 接口与 CliExecutor（dsh / Codex 两条 CLI 主线）、GitProvider（fake / gitea）、CI 质量门禁与 webhook 回传，以及代码变更记录与回滚点。

- `reference/`：完整参考实现（截至本版本）
- `design/board/`：需求看板改版原型（含 v4 新增：创建代码任务弹窗、运行详情变更区、看板 CI 标记）

## 本版本新增能力

- **统一 Runner 接口**：`HarnessRunner` 与 `CliExecutor` 实现同一 `run_code(ctx, ws) → RunArtifact` 签名；调用方不感知底层；弹窗只选 Runner，GitProvider 跟随 `GIT_PROVIDER` 配置。
- **CliExecutor**：子进程驱动 dsh / Codex CLI，读 JSONL 事件流，私有 HOME，超时与进程树清理；`CLI_DSH_BIN` / `CLI_CODEX_BIN` 可配置。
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

## 运行测试

离线测试不需要任何 API Key（SQLite + FakeProvider + FakeEmbedding + FakeGit）：

```bash
PROVIDER=fake RUN_MODE=inline EMBEDDING_PROVIDER=fake GIT_PROVIDER=fake \
  DATABASE_URL=sqlite:///./.test.db PYTHONIOENCODING=utf-8 \
  .venv/Scripts/python -m pytest -q -p no:cacheprovider tests
```

176 项测试全部通过（W1 15 + W2 21 + W3 29 + v4 111）。

## 目录导览

`reference/shipcycle/` 新增与重点：

| 路径 | 管什么 |
|---|---|
| `runners/__init__.py` | `Runner` Protocol、`CodeContext`、`RunArtifact`、`get_runner` |
| `runners/providers/harness_runner.py` | 现有 DeepSeek Harness 实现 Runner 接口 |
| `runners/providers/cli_executor.py` | dsh / Codex 子进程驱动，JSONL 事件解析 |
| `engine/git_provider.py` | `GitProvider` Protocol、`FakeGitProvider`、`GiteaProvider` |
| `engine/publish.py` | `publish_changes`：提交、PR、`code_changes` 落盘 |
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

**1. 启动 Gitea + act_runner**

```bash
cp .env.example .env   # 编辑：填 POSTGRES_PASSWORD、切换 GIT/CI provider
docker compose --profile gitea up -d --build
```

**2. 初始化 Gitea**

浏览器打开 `http://localhost:3000`，完成初始化，创建管理员账号 `beichen`。生成管理员 Access Token（Settings → Applications），填入 `.env`：

```
GITEA_TOKEN=<token>
```

**3. 创建示例仓库并推入语料**

```bash
# Gitea 上新建仓库 beichen/sample-repo（Web UI 或 API）
cd /path/to/shared/sample-repo
git remote add gitea http://beichen:<token>@localhost:3000/beichen/sample-repo.git
git push gitea main
```

**4. 推入 CI 工作流**

```bash
mkdir -p .gitea/workflows
cp versions/v4-delivery/reference/deploy/gitea/ci.yml .gitea/workflows/ci.yml
git add .gitea && git commit -m "ci: add ShipCycle CI workflow"
git push gitea main
```

**5. 配置 Actions secret**

Gitea 仓库 → Settings → Actions → Secrets，新增 `CI_HOOK_TOKEN`，值与 `.env` 中的 `CI_HOOK_TOKEN` 一致。

**6. 切换 provider 并重启**

```bash
# .env 中修改：
GIT_PROVIDER=gitea
CI_PROVIDER=gitea
GITEA_URL=http://gitea:3000
GITEA_PUBLIC_URL=http://localhost:3000
```

```bash
docker compose --profile gitea up -d
```

创建代码任务 → 确认规格包后在工作台发起代码运行 → 运行结束后 Gitea 出现分支与 PR → Actions 触发 → 回调平台 → 运行进 `awaiting_review` → 批准后需求进入「已交付」。

架构说明见 [docs/architecture-v4.html](../../docs/architecture-v4.html)（总览及执行器 / Git / CI 三份分册），前端规范见 [docs/ui-spec.md](../../docs/ui-spec.md)。
