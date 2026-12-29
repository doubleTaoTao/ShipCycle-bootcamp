# ShipCycle 企业级 AI 研发效能平台

> **作者本人**（GitHub 账号 doubleTaoTao）可自行开展付费培训等商业活动，并可另行授权。**获作者授权的个人或组织**可在授权范围内使用本项目。除非作者另有明确约定，仍须标注出处。
>
> **其他使用者**仅可按 [ShipCycle 个人学习许可](LICENSE) 进行个人非商业自学，须保留项目名称和原仓库链接。标注出处不代表获得商用或再分发许可。
>
> 署名示例为 `来源：ShipCycle（https://github.com/doubleTaoTao/ShipCycle-bootcamp）`

平台把需求、规格、AI 运行、模型调用、工具调用、验证结果和审批放进同一套记录，让 AI 产出的每一处改动都能追溯到需求、输入、证据和责任人。

- **研发助理**：聊天式工作入口，通过工具调用登记需求、澄清需求、发起运行、检索知识库（`rag_query`）。
- **知识库与规格工作流**：规范、数据字典、故障复盘按标题结构切分后向量化；检索按项目与角色过滤，命中带原文引用，资料不足时明确返回知识缺口；分析 → 设计 → 评审三步工作流生成版本化规格包，maintainer 确认后锁定。
- **交付循环（Cycle）**：执行 → 验证 → 反馈 → 限次修复；超出边界或修复用尽时转人工，AI 不能自行合并或发布。
- **需求看板**：按「该谁动手」组织需求，栏位由规则推导，等待人工都有明确出口（澄清采纳、规格确认、代码批准 / 打回、人工接管）。
- **统一运行记录**：聊天、澄清、代码任务、规格工作流都是一次运行（Run），模型调用、工具调用和事件都挂在 `run_id` 与 `trace_id` 上。
- **可替换**：模型经 Provider Adapter 接入（当前为 DeepSeek），向量经 Embedding Provider 接入（离线 FakeEmbedding / OpenAI 兼容接口），执行器经 Runner 接口接入。

## 版本

每个版本都有独立目录（截至该版本的完整可运行代码与原型）和对应的 git tag：

| tag | 目录 | 主题 | 新增能力 |
|---|---|---|---|
| `v1.0` | [versions/v1-framework](versions/v1-framework/README.md) | 框架搭建 | 项目/需求/运行领域模型、成员校验、最小 Harness、交付循环状态机、研发助理 |
| `v2.0` | [versions/v2-knowledge](versions/v2-knowledge/README.md) | 知识库与规格工作流 | 知识库与检索评估、顺序规格工作流、规格包版本与确认、`rag_query` |
| `v3.0` | [versions/v3-board](versions/v3-board/README.md) | 需求看板 | 需求看板、工作台外壳、交付生命周期状态机、人工接管 |
| `v4.0` | [versions/v4-delivery](versions/v4-delivery/README.md) | 代码交付循环 | 统一 Runner 接口、CliExecutor（dsh / codex）、GitProvider（fake / gitea）、CI 质量门禁与 webhook、变更记录与回滚点 |

查看某个版本：`git checkout v1.0`，或直接进入对应 `versions/` 目录。每个版本目录的 README 写有运行方式、测试、目录导览与相对上一版的改动。

## 界面预览

<table>
  <tr>
    <td colspan="2"><img src="docs/screenshots/home.png" alt="首页"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/run-ci-pass.png" alt="代码运行 · CI 通过"></td>
    <td><img src="docs/screenshots/board-drawer.png" alt="需求抽屉 · 交付路径全部完成"></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/req-detail-done.png" alt="需求详情 · 交付路径全部完成"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/smoke-test-3.jpg" alt="冒烟测试 3"></td>
    <td><img src="docs/screenshots/smoke-test-4.jpg" alt="冒烟测试 4"></td>
  </tr>
</table>

## 架构

```mermaid
flowchart LR
  subgraph trusted["平台 · 可信区"]
    web["工作台<br/>React + TS"]
    api["API 控制面<br/>FastAPI · 成员校验 · SSE"]
    rq[["Redis + RQ"]]
    worker["执行层 Worker<br/>交付循环 · 规格工作流"]
    pg[("PostgreSQL 16<br/>pgvector<br/>知识库 · 规格包 · 变更记录")]
    web --> api
    api -->|投递运行| rq --> worker
    api --> pg
    worker --> pg
    api -. SSE 事件 .-> web
  end
  ds["DeepSeek API"]
  subgraph runner["执行器层"]
    harness["HarnessRunner<br/>工具循环（read/write/run）"]
    cli["CliExecutor<br/>dsh / codex 子进程"]
  end
  subgraph git["Git + CI"]
    gitea["Gitea<br/>分支 · PR · Actions"]
    act["act_runner<br/>compile · ruff · pytest"]
    gitea --> act
    act -->|POST /hooks/ci| api
  end
  subgraph sandbox["隔离工作区 · 不可信"]
    ws["示例仓库副本<br/>命令白名单 + 超时<br/>无 DB 凭据 / 无模型 Key"]
  end
  worker -->|模型调用| ds
  worker --> harness & cli
  harness & cli -->|write_file · run_command| ws
  worker -->|publish_changes| gitea
```

运行状态：

```mermaid
stateDiagram-v2
  [*] --> ready
  ready --> executing
  executing --> verifying: Harness / CLI 停止
  verifying --> awaiting_review: 澄清 / 规格 / 代码机器通过，等待人工
  verifying --> succeeded: 对话完成
  verifying --> feedback: 有关卡失败
  verifying --> executing: 规格步骤重试 / 设计修订
  feedback --> repairing: 修复次数未达上限
  repairing --> executing: 带反馈重新执行
  feedback --> handed_off: 修复用尽 / 越界 / 高风险
  verifying --> handed_off: 改动触及受保护路径
  ready --> handed_off: 人工转交
  executing --> handed_off: 人工转交
  awaiting_review --> handed_off: 打回且无修复预算
  awaiting_review --> succeeded: 采纳 / 确认 / 批准
  awaiting_review --> repairing: 代码评审打回且仍有预算
  handed_off --> ready: 人工接管后恢复
  handed_off --> cancelled: 终止
  ready --> cancelled: 取消
  executing --> cancelled: 取消
  verifying --> cancelled: 取消
  succeeded --> [*]
  failed --> [*]
  cancelled --> [*]
```

完整架构说明见 [docs/architecture-v1.html](docs/architecture-v1.html)、[docs/architecture-v2.html](docs/architecture-v2.html)、[docs/architecture-v3.html](docs/architecture-v3.html)、[docs/architecture-v4.html](docs/architecture-v4.html)（总览及执行器 / Git / CI 三份分册），版本路线见 [docs/roadmap.html](docs/roadmap.html)，工作台视觉与交互规则见 [docs/ui-spec.md](docs/ui-spec.md)。

## 目录

```text
shipcycle-bootcamp/
├── docs/
│   ├── architecture-v1.html     v1 技术架构（分层、组件、时序、部署）
│   ├── architecture-v2.html     v2 知识服务与规格工作流
│   ├── architecture-v3.html     v3 需求看板与交付生命周期状态机
│   ├── architecture-v4.html     v4 代码交付循环总览
│   ├── architecture-v4-executor.html     v4 执行器与 CLI 接入
│   ├── architecture-v4-git.html         v4 代码任务与 Git 变更
│   ├── architecture-v4-ci.html          v4 Gitea 背景与 CI 门禁与部署
│   ├── roadmap.html             版本路线与接口稳定性
│   └── ui-spec.md               工作台 UI 规范（令牌、组件、页面规则、禁止项）
├── shared/
│   ├── sample-repo/             示例业务仓库：北辰云商退款模块
│   └── knowledge/               知识库语料：PAY / MALL / LOG 文档与评估问题集
└── versions/
    ├── v1-framework/            v1.0 · 框架搭建
    │   ├── README.md
    │   ├── design/              可点击 HTML 原型
    │   └── reference/           完整参考实现
    ├── v2-knowledge/            v2.0 · 知识库与规格工作流
    │   ├── README.md
    │   ├── design/
    │   └── reference/
    └── v3-board/                v3.0 · 需求看板
        ├── README.md
        ├── design/board/        看板改版原型
        └── reference/
    └── v4-delivery/             v4.0 · 代码交付循环（进行中）
        ├── design/              原型（创建代码任务弹窗、变更区、CI 标记）
        └── reference/           完整参考实现
```

## 技术栈

<table>
  <tr>
    <td width="50%" valign="top"><strong>🎨 前端</strong><br>React 18 · TypeScript · Vite<br>TanStack Query · Phosphor Icons</td>
    <td width="50%" valign="top"><strong>⚙️ 后端</strong><br>Python 3.12 · FastAPI · Pydantic v2<br>SQLAlchemy 2 · Alembic</td>
  </tr>
  <tr>
    <td valign="top"><strong>🗄️ 数据与队列</strong><br>PostgreSQL 16（pgvector 镜像）<br>Redis 7 + RQ · SQLite（离线测试）</td>
    <td valign="top"><strong>🤖 模型</strong><br>DeepSeek（OpenAI 兼容协议）<br>FakeProvider（仅用于离线测试）</td>
  </tr>
  <tr>
    <td valign="top"><strong>🔎 向量</strong><br>FakeEmbedding（离线确定性哈希，1024 维）<br>OpenAI 兼容 embeddings 接口<br>如 SiliconFlow BAAI/bge-m3</td>
    <td valign="top"><strong>✅ 质量</strong><br>ruff · pytest</td>
  </tr>
  <tr>
    <td colspan="2" valign="top"><strong>🚀 部署</strong><br>Docker Compose</td>
  </tr>
</table>
