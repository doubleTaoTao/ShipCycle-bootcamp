# ShipCycle v2.0 · 知识库与规格工作流

> **作者本人**（GitHub 账号 doubleTaoTao）可自行开展付费培训等商业活动，并可另行授权。**获作者授权的个人或组织**可在授权范围内使用本项目。除非作者另有明确约定，仍须标注出处。
>
> **其他使用者**仅限个人非商业自学，须保留 [ShipCycle](https://github.com/doubleTaoTao/ShipCycle-bootcamp) 项目名称和原仓库链接。署名不代表获得商用或再分发许可。详见[个人学习许可](../../LICENSE)。

在 v1.0 基础上新增知识库、检索评估、顺序规格工作流与规格包，以及研发助理的只读 `rag_query` 工具。语料在仓库根目录的 `shared/knowledge/`。

- `reference/`：完整参考实现（截至本版本）
- `design/`：可点击 HTML 原型（新增知识库、规格包、工作流运行）

## 本版本新增能力

- **知识服务**（`shipcycle/knowledge/`）：按标题结构切分 Markdown（标题路径 + 1-based 行号，围栏代码块不切开，超长段窗口切分带重叠）；`FakeEmbedding`（确定性哈希，离线）与 `OpenAICompatEmbedding`（OpenAI 兼容 `/embeddings`）；检索在 SQL 中按项目、状态与角色过滤，低于阈值返回知识缺口，命中带原文引用，高角色引用按查看者角色脱敏。
- **语料与评估**：`shared/knowledge`（PAY 8 篇 + MALL 1 篇 + LOG 1 篇，共 53 个片段）；PAY 评估集 13 题，种子语料基线 `passed 13/13`、`leak_count 0`；评估留档，详情按角色脱敏。
- **顺序规格工作流**：分析 → 设计 → 评审三步，每步固定证据包检索 → 编号引用注入 → 模型输出 JSON → 门禁校验；门禁失败带字段级反馈重试，评审 blocker 退回设计修订，检索缺口暂停并转人工（可 resume 续跑）。
- **规格包**：三步通过后组装版本化 `SpecPackage`（用户故事、验收标准、接口契约、任务、评审意见、合并引用）；maintainer 及以上确认后锁定，旧版本作废，需求变为 `active`。
- **研发助理 `rag_query`**：只读检索知识库并记录工具调用，引用按提问者角色脱敏。
- **前端**：知识库页（检索 / 文档 / 评估）、规格包列表与详情、需求详情「规格包」区、工作流运行步骤视图、产物抽屉、toast 与侧栏折叠。

## 运行

```bash
cd versions/v2-knowledge/reference
python -m venv .venv && . .venv/Scripts/activate     # Ubuntu: . .venv/bin/activate
pip install -e ".[dev]"
make test                                            # 离线测试 + 单元测试
```

本地联调（SQLite + Fake 模型 + Fake 向量）：

```bash
export PROVIDER=fake RUN_MODE=inline EMBEDDING_PROVIDER=fake DATABASE_URL=sqlite:///./.dev.db
python -m alembic upgrade head && python -m shipcycle.seed     # seed 会导入 shared/knowledge 语料（10 篇 / 53 个片段）
python -m uvicorn shipcycle.main:app --host 127.0.0.1 --port 8000
cd web && npx vite --host 127.0.0.1 --port 5173
```

Docker Compose：`cd versions/v2-knowledge/reference && cp .env.example .env && docker compose up -d --build`；compose 会把 `shared/knowledge` 只读挂载到 `/app/knowledge`。

### Embedding 方案

| Provider | 何时用 | 说明 |
|---|---|---|
| `EMBEDDING_PROVIDER=fake`（默认） | 离线测试、单测、本地联调 | `FakeEmbedding`：ASCII 词 + 中文二元组做 blake2b 哈希分桶、词频加权、L2 归一化，模型名 `fake-hash-1024`。确定性、零依赖。 |
| `EMBEDDING_PROVIDER=openai_compat` | 真实语义检索 | `OpenAICompatEmbedding`：任意兼容 `POST /embeddings` 的服务（`.env.example` 默认 SiliconFlow `BAAI/bge-m3`，1024 维）。需要 `EMBEDDING_API_KEY`。 |

`KNOWLEDGE_MIN_SCORE=0.20` 是在 FakeEmbedding + 种子语料上校准的阈值；换真实模型后必须重跑评估（`POST /projects/{key}/knowledge/eval`）重新校准。更换向量模型或维度后，重新运行 `python -m shipcycle.seed` 会按 `embedding_model` 或维度差异自动重建全部片段。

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
| `knowledge/chunking.py` | 结构感知的 Markdown 切分（标题路径 + 行号），建议从这里读起 |
| `knowledge/embedding.py` | FakeEmbedding 与 OpenAI 兼容 Embedding |
| `knowledge/service.py` | 入库、按项目 / 状态 / 角色过滤的检索与缺口判断 |
| `knowledge/eval.py` | 固定问题集评估指标 |
| `domain/spec.py` | 三步输出契约、门禁校验、规格包组装与确认 |
| `engine/workflow.py` | 分析 → 设计 → 评审顺序工作流（重试、修订、缺口暂停与恢复） |
| `api/routers/knowledge.py`、`api/routers/specs.py` | 知识库与规格包接口 |
| `store/tables_knowledge.py`、`store/tables_specs.py` | 知识库与规格包相关表 |
| `engine/executor.py`、`engine/states.py` | v1 的交付循环与状态机 |

`reference/web/src/pages/Knowledge.tsx`、`Specs.tsx` 是新增页面。

## 接口速览

知识库（项目路径参数 `{key}` 为 PAY / MALL / LOG）：

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/v1/projects/{key}/knowledge/documents` | 成员（按 `min_role` 过滤） | 列出可见文档 |
| POST | `/api/v1/projects/{key}/knowledge/documents` | developer+ | 新增文档：切分、向量化；slug 重复返回 409 `DOCUMENT_EXISTS` |
| GET | `/api/v1/knowledge/documents/{doc_id}` | 成员且角色 ≥ `min_role` | 文档元数据 + 片段列表 |
| PUT | `/api/v1/knowledge/documents/{doc_id}` | developer+ 且可见 | 更新正文并重建片段 |
| PATCH | `/api/v1/knowledge/documents/{doc_id}` | maintainer+ 且可见 | 修改元数据 |
| DELETE | `/api/v1/knowledge/documents/{doc_id}` | maintainer+ 且可见 | 删除文档及片段 |
| POST | `/api/v1/projects/{key}/knowledge/search` | 成员（按角色过滤） | 检索：`gap`、`gap_reason`、带分数与定位的 `results` |
| POST | `/api/v1/projects/{key}/knowledge/eval` | developer+ | 按固定问题集运行评估并留档 |
| GET | `/api/v1/projects/{key}/knowledge/eval-runs` | 成员 | 评估历史 |
| GET | `/api/v1/knowledge/eval-runs/{run_id}` | 成员（按角色脱敏） | 评估详情 |

规格包与工作流：

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/api/v1/requirements/{req_id}/spec-workflow` | developer+ | 发起规格工作流（202）；已有进行中的工作流返回 409 |
| GET | `/api/v1/requirements/{req_id}/specs` | 成员 | 规格包版本列表 |
| GET | `/api/v1/specs/{spec_id}` | 成员且角色 ≥ `min_role` | 规格包详情 |
| POST | `/api/v1/specs/{spec_id}/confirm` | maintainer+ | 确认并锁定草稿版本 |
| GET | `/api/v1/runs/{run_id}/steps` | 成员 | 工作流步骤、尝试、门禁、证据与结构化输出 |

## 相对 v1.0 的改动

代码新增 27 个文件、修改 23 个文件（仅统计 `reference/` 内受版本控制的文件）。新增：

- 知识服务：`shipcycle/knowledge/{__init__,chunking,corpus,embedding,eval,service}.py`
- 存储与迁移：`migrations/versions/002_knowledge_spec.py`、`shipcycle/store/{tables_knowledge,tables_specs,types}.py`
- 工作流与规格：`shipcycle/domain/spec.py`、`shipcycle/engine/workflow.py`、`shipcycle/api/routers/{knowledge,specs}.py`
- 前端：`web/src/pages/{Knowledge,Specs}.tsx`
- 测试：`tests/acceptance/{test_knowledge,test_eval,test_rag_tool,test_workflow}.py` 与 `tests/unit/{test_chunking,test_embedding,test_eval,test_retrieval,test_seed_knowledge,test_spec}.py`

修改的 23 个文件：`.env.example`、`Makefile`、`compose.yaml`、`pyproject.toml`、`shipcycle/api/routers/{projects,runs}.py`、`shipcycle/api/serialize.py`、`shipcycle/config.py`、`shipcycle/engine/{assistant,executor,states}.py`、`shipcycle/main.py`、`shipcycle/seed.py`、`shipcycle/store/__init__.py`、`tests/conftest.py`、`web/src/{App.tsx,api.ts,pages/Projects.tsx,pages/Requirements.tsx,pages/RunDetail.tsx,shell.tsx,styles.css,ui.tsx}`；完整明细用 `git diff v1.0:versions/v1-framework/reference v2.0:versions/v2-knowledge/reference --stat` 查看。

架构说明见 [docs/architecture-v2.html](../../docs/architecture-v2.html)，前端规范见 [docs/ui-spec.md](../../docs/ui-spec.md)。
