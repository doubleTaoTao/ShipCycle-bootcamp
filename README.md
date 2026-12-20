# ShipCycle

企业级 AI 研发效能平台。平台把需求、规格、AI 运行、模型调用、工具调用、验证结果和审批放进同一套记录，让 AI 产出的每一处改动都能追溯到需求、输入、证据和责任人。

- **研发助理**：聊天式工作入口，通过工具调用登记需求、澄清需求、发起运行。
- **交付循环（Cycle）**：执行 → 验证 → 反馈 → 限次修复；超出边界或修复用尽时转人工，AI 不能自行合并或发布。
- **统一运行记录**：聊天、澄清、代码任务、规格工作流都是一次运行（Run），模型调用、工具调用和事件都挂在 `run_id` 与 `trace_id` 上。
- **可替换**：模型经 Provider Adapter 接入（当前为 DeepSeek），向量经 Embedding Provider 接入（离线 FakeEmbedding / OpenAI 兼容接口），执行器经 Runner 接口接入。

## 版本

每个版本都有独立目录（截至该版本的完整可运行代码与原型）和对应的 git tag：

| tag | 目录 | 主题 | 新增能力 |
|---|---|---|---|
| `v1.0` | [versions/v1-framework](versions/v1-framework/README.md) | 框架搭建 | 项目/需求/运行领域模型、成员校验、最小 Harness、交付循环状态机、研发助理 |

查看这个版本：`git checkout v1.0`，或直接进入对应 `versions/` 目录。版本的 README 写有运行方式、测试与目录导览。

## 架构

```mermaid
flowchart LR
  subgraph trusted["平台 · 可信区"]
    web["工作台<br/>React + TS"]
    api["API 控制面<br/>FastAPI · 成员校验 · SSE"]
    rq[["Redis + RQ"]]
    worker["执行层 Worker<br/>交付循环 · 规格工作流 · Harness 工具循环"]
    pg[("PostgreSQL 16<br/>pgvector<br/>知识库 · 规格包 · 评估")]
    web --> api
    api -->|投递运行| rq --> worker
    api --> pg
    worker --> pg
    api -. SSE 事件 .-> web
  end
  ds["DeepSeek API"]
  subgraph sandbox["隔离工作区 · 不可信"]
    ws["示例仓库副本<br/>命令白名单 + 超时<br/>无 DB 凭据 / 无模型 Key"]
  end
  worker -->|模型调用| ds
  worker -->|write_file · ruff · pytest| ws
```

两层循环：

```mermaid
stateDiagram-v2
  [*] --> ready
  ready --> executing
  executing --> verifying: Harness 工具循环停止
  verifying --> awaiting_review: 三关全部通过
  verifying --> feedback: 有关卡失败
  feedback --> repairing: 修复次数未达上限
  repairing --> executing: 带反馈重新执行
  feedback --> handed_off: 修复用尽 / 越界 / 高风险
  verifying --> handed_off: 改动触及受保护路径
  handed_off --> ready: 人工接管后恢复
  awaiting_review --> [*]
```

架构说明见 [docs/architecture-v1.html](docs/architecture-v1.html)。

## 目录

```text
shipcycle-bootcamp/
├── docs/
│   ├── architecture-v1.html     v1 技术架构（分层、组件、时序、部署）
├── shared/
│   └── sample-repo/             示例业务仓库：北辰云商退款模块
└── versions/
    └── v1-framework/            v1.0 · 框架搭建
        ├── README.md
        ├── design/              可点击 HTML 原型
        └── reference/           完整参考实现
```

## 技术栈

| 层 | 选型 |
|---|---|
| 前端 | React 18 · TypeScript · Vite · TanStack Query · Phosphor Icons |
| 后端 | Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2 · Alembic |
| 数据 | PostgreSQL 16（pgvector 镜像）· Redis 7 + RQ · SQLite（离线测试） |
| 模型 | DeepSeek（OpenAI 兼容协议）；FakeProvider 仅用于离线测试 |
| 质量 | ruff · pytest |
| 部署 | Docker Compose |
