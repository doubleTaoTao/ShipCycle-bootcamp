# ShipCycle 工作台 UI 规范

适用对象：`versions/v2-knowledge/reference/web`（v1 建立、v2 扩展）以及后续版本的 React 工作台、HTML 原型。
实现以 `web/src/styles.css`、`ui.tsx`、`shell.tsx` 为准；本文件是规则摘要，冲突时以代码与设计稿 6.8 为准。

## 1. 设计令牌

全部视觉数值集中在 `styles.css` 的 `:root` 与 `html[data-theme="dark"]`，组件与页面只引用变量。

### 1.1 色板

| 类别 | 变量 | 浅色 | 深色 | 用途 |
|---|---|---|---|---|
| 主色 | `--accent` | `#0E7C74` | `#3CC7B8` | 主按钮、选中态、链接、引用编号、焦点环 |
| 主色悬停 | `--accent-hover` | `#0A655F` | `#5ED6C9` | 主按钮与主色文字悬停 |
| 主色浅底 | `--accent-soft` | `#E6F4F2` | `#13302D` | 柔和按钮、焦点阴影、头像底 |
| 主色前景 | `--on-accent` | `#fff` | `#06201D` | 主色底上的文字 |
| 文本 | `--fg` / `--fg-2` / `--fg-3` / `--fg-4` | `#1A1D21` / `#5B6370` / `#8A919C` / `#A8AEB8` | `#E8EAED` / `#A9B0BA` / `#6C737D` / `#565C65` | 正文 / 次级 / 弱提示 / 占位与分隔图标 |
| 画布与表面 | `--canvas` / `--surface` | `#F7F8F9` / `#fff` | `#0F1215` / `#161A1E` | 页面底色 / 卡片与面板 |
| 层次底 | `--soft` / `--sunken` / `--hover` / `--selected` | `#F5F6F7` / `#F0F2F4` / `#F0F2F4` / `#E9ECEF` | `#1A1F24` / `#1C2126` / `#1F252B` / `#252C33` | 弱块 / 凹陷区 / 悬停 / 选中 |
| 描边 | `--border` / `--border-soft` / `--border-strong` | `#E3E6EA` / `#EDEFF2` / `#CDD2D8` | `#262C32` / `#1F2429` / `#363D45` | 常规 / 内部分隔 / 控件边框 |
| 状态 | `--info` / `--success` / `--warn` / `--error` / `--neutral` | `#2F6FD6` / `#1F8A5B` / `#B26B00` / `#C8413B` / `#6B7280` | `#7AA7F0` / `#4CC38A` / `#F0B44C` / `#F08A84` / `#9CA3AF` | 见下 |

状态色语义固定，不用于装饰：

- `success`：完成、通过、已确认、生效。
- `warn`：待澄清、待确认、知识缺口、已转人工、脱敏提示、阻断或轻微评审问题（阻断用 `error` 更重）。
- `error`：失败、未通过、越界、阻断问题。
- `info`：执行中、验证中、进行中、POST 等方法标记。
- `neutral`：草稿之外的默认/取消/已作废/待执行。
- `accent`：待评审、已澄清、草稿等需要主色强调的状态。

### 1.2 字体与字号

| 用途 | 字体 | 字号 / 字重 |
|---|---|---|
| 正文 | `--font`：Inter, PingFang SC, Microsoft YaHei, system-ui | 14px / 1.55 |
| 代码、编号、分数、哈希 | `--mono`：JetBrains Mono, Consolas | 12.5px，`tabular-nums` |
| 页头 H1 | `--font` | 22px / 600，`letter-spacing:-.01em` |
| 面板标题 H2 | `--font` | 15px / 600 |
| 小节标题 H3 / `.sec-title` | `--font` | 13px / 600；`.sec-title` 12px / 500 `--fg-3` |
| 侧栏标题 | `--font` | 14px / 600 |
| 按钮、列表项 | `--font` | 13px / 500 |
| 徽标、提示、表头 | `--font` | 11.5–12.5px |

### 1.3 圆角、尺寸与间距

| 令牌 | 值 | 用途 |
|---|---|---|
| `--r-ctl` | 7px | 按钮、输入框 |
| `--r-block` | 9px | 引用块、片段、步骤卡、契约表、缺口条 |
| `--r-card` | 14px | 面板与卡片 |
| `--r-pop` | 8px | 浮层、菜单 |
| `--r-side` | 16px | 卡片式二级侧栏 |
| `--r-pill` | 999px | 徽标、chip |
| `--rail-w` | 56px | 图标栏 |
| `--side-w` | 304px | 二级侧栏 |
| `--drawer-w` | 440px | 产物抽屉 |
| `--top-h` | 48px | 顶栏 |

间距取 2 / 4 / 6 / 8 / 10 / 12 / 14 / 16 / 18 / 20 / 24 / 28 px 一档；页面内容 `max-width:1200px`，内边距 `22px 28px 48px`；面板内边距 14px；列表行最小高度 54px；控件高度 32px（小号 28px）。

### 1.4 阴影与动效

- `--shadow-panel`：面板与卡片；`--shadow-pop`：菜单、弹层、抽屉浮起。
- `--ring`：`0 0 0 3px var(--accent-soft)`，用于聚焦与目标片段高亮。
- 动效令牌：`--ease: cubic-bezier(.2,.7,.2,1)`，`--dur: 180ms`，侧栏折叠 `--side-dur: 220ms`，抽屉进入 220ms。
- 悬停只改颜色与覆盖层，不移动、不缩放元素；`prefers-reduced-motion: reduce` 时关闭动画与过渡。
- 明暗主题通过 `html[data-theme]` 切换，状态存 `localStorage`（`sc.theme`）；主题切换时背景与文字有 280ms 过渡。

## 2. 组件清单与用法

| 组件 | 位置 | 规则 |
|---|---|---|
| Button | `.btn` + `.btn-primary` / `.btn-soft` / `.btn-ghost` / `.btn-danger` / `.btn-danger-solid` / `.btn-sm` / `.btn-icon` | 一个区域最多一个主按钮；图标用 Phosphor 16px；禁用时 45% 不透明度并保留原因说明（如「需要 maintainer 及以上角色」）。 |
| Badge / 状态胶囊 | `Badge`、`RunBadge`、`ReqBadge`、`StepBadge`、`SpecBadge`、`DocBadge`（`.badge[data-tone]`） | 高度 26px（小号 24px），8% 同色底 + 同色描边 + 同色文字 + 13px 图标；只承载真实状态，不写形容词；`lamp` 用于进行中状态。 |
| Chip | `.chip` | 24px 胶囊，sunken 底；用于项目标识、Runner、计数、快捷筛选。 |
| Tabs | `Tabs`（`.tabs` / `.tab`） | 分段控件，sunken 底 + 选中项 surface 浮起；可带计数 `.n`。 |
| Panel | `.panel`、`.panel-head`、`.panel-body`、`.panel-foot` | 卡片圆角 14px + `--shadow-panel`；页头标题 15/600，右侧放状态、说明与图标按钮；底部操作放 `.run-foot` 或 `.panel-foot`。 |
| Row | `.row`（`.row--reqs` / `.row--specs`） | 一体化列表：无列头，grid 列宽在页面级覆盖；主标题 `.t1` 单行省略，次信息 `.t2` 次级色；悬停显示 `.hover-act`。 |
| Input / Textarea | `.input`、`.kb-textarea` | 32px 高、`--r-ctl` 圆角；聚焦边框变主色并带 `--ring`；必须带 `aria-label` 或 `<label>`。 |
| Select | `Select`（自绘） | 触发器 + 弹出菜单，支持方向键 / Enter / Esc 与点击外部关闭；**不使用浏览器原生 `<select>`**。 |
| Menu | 身份切换 `.idmenu` / `.menu` | `role="menu"`，当前项 `aria-checked`；点击外部或 Esc 关闭并归还焦点。 |
| Drawer | `Shell` 的 `drawer` 插槽、`.drawer`、`.drawer-grip` | 右侧 440px 产物抽屉，默认不显示；页头按钮打开，关闭按钮 / Esc / 切路由关闭；≤1100px 时浮在内容上方。 |
| Toast | `toast(message)`（`.toast`） | 底部居中、自动消失（约 2.2s），`role="status"`；只做轻提示（已复制、已保存、规格包已锁定），错误信息放行内 `role="alert"`。 |
| Evidence 引用块 | `CitationList`（`.cite-list` / `.cite`） | 每条带 `[ref]` 编号 + 《文档标题》v版本 + 标题路径 + 行号范围；可点击时跳到 `/knowledge?doc=…&chunk=…`；角色不足时渲染脱敏条 `[data-redacted=true]`（warn 色，说明「需要 X 及以上角色查看」），不渲染标题与路径。 |
| 确认框 | `useConfirm()`（`ConfirmProvider`） | 自绘对话框：标题、正文、确认文案；用于「确认并锁定规格包」「删除文档」等不可逆操作；**不使用 `window.confirm`**。 |
| 空态 | `Empty`（`.empty`） | 大图标 + 标题 + 一句下一步指引（如「到需求详情页发起一次规格工作流」）。 |
| 加载 / 错误 | `Loading`、`ErrorView` | 加载为「加载中…」弱提示；错误显示 `{"error":{"code","message"}}` 中的 message，并保留行内 `role="alert"`。 |
| 知识缺口条 | `.gap-banner` | warn 底色 + 图标 + 「知识缺口」标题 + 具体原因（最高分与阈值）+ 建议补充方向。 |
| 结果卡片 | `.result-card` | 分数徽标 `.kb-score`、标题、版本、类型、查看原文按钮；标题路径与行号 `.kb-loc`；正文 `.kb-snippet`。 |
| 片段块 | `.chunk` / `.chunk.target` | 标题路径 + 行号 + 序号 + 正文；检索跳转定位到的片段加 `target`（主色描边 + `--ring`）。 |
| 指标卡 | `.metric-card` / `.metric-grid` | 标签 12px 次级色，数值 17px/600 `tabular-nums`；用于评估指标。 |
| 步骤时间线 | `StepCard`（`.step-card`、`.attempt`、`.attempt-query`、`.attempt-output`、`.contract`、`.contract-table`） | 折叠头：序号、步骤名、状态徽标、尝试次数；展开后每次尝试依次显示状态、门禁结果、Token、检索查询、证据引用、反馈、门禁错误、结构化输出；契约用两段表格（字段表 + 错误码表）。 |

## 3. 页面规则

### 3.1 布局

- 图标栏 56px：只放业务入口（研发助理、项目、需求、规格、知识库、运行、功能地图）与底部主题切换，`aria-label` + `data-tip`。
- 二级侧栏 304px：整块卡片浮在画布上（`--r-side` 16px 圆角），标题与列表共用同一张卡；侧栏头部有折叠按钮（`SidebarSimple`），状态存 `localStorage` 的 `sc.sideCollapsed`，折叠后主区占满，≤1180px 自动隐藏的逻辑保留。
- 顶栏 48px：左侧面包屑，右侧项目 chip 与身份切换。
- 主区 `main` 可滚动，`max-width:1200px` 居中；抽屉在右侧独立一列。

### 3.2 页头与面包屑

- 页头：H1（22/600）+ 一句说明（13px 次级色，≤60ch）+ 右侧 `.actions`（刷新图标按钮、主操作按钮）。不加眉标。
- 面包屑：`父级 › 当前`，当前页加粗；`需求 > PAY-12`、`规格 > 规格包`、`运行 > PAY-R-12`。
- 详情页页头可在 H1 同一行放编号（等宽弱提示）与状态徽标（如 `规格包 v1` + `草稿`）。

### 3.3 身份与项目切换

- 顶栏右侧显示当前项目 chip（`folders` 图标 + 项目 key）与身份按钮（头像、姓名、`项目 · 角色`）。
- 身份菜单列出全部开发身份（owner / maintainer / developer / 非成员），当前项打勾；菜单顶部注明「开发身份 · 正式鉴权上线后替换」。
- 切换身份后，所有以当前身份为 key 的查询重新请求；非成员看到 403 空态（`lock-key` 图标 + 请求 403 说明）。
- 角色决定主操作是否可用：发起规格工作流需要 developer 及以上；确认并锁定规格包需要 maintainer 及以上；删除文档、更新正文等按后端 `ensure_member` 返回的 403/409 在行内展示。

### 3.4 引用跳转

- 任何引用块（步骤证据、规格包依据、评估命中）点击后跳到 `/knowledge?doc=<id>&chunk=<id>`。
- 知识库页收到查询参数后切到「文档」视图、选中该文档并高亮 `.chunk.target`，随后把地址栏还原为 `/knowledge`。
- 脱敏引用不可点击，不暴露文档标题、标题路径与行号。

### 3.5 知识库页面

- 侧栏：标题 +「新增文档」；类型 / 状态两个自绘 Select 筛选；标题或 slug 搜索框；文档列表项显示标题、类型 · 版本、状态徽标、以及 `min_role` 不是 viewer 时的锁标。
- 主区三个 Tab：检索 / 文档 / 评估。
  - 检索：输入框 + 检索按钮 + 缺口示例；有结果时列出结果卡片（分数降序、查看原文），无结果时显示缺口条与原因；底部注明 embedding 模型、top-k 与阈值。
  - 文档：元数据表（slug、类型、版本、最低角色、来源、片段数、模型、内容哈希、更新时间）+ 操作按钮 + 片段列表；点击引用定位的片段高亮。
  - 评估：指标卡（通过/总数、hit@k、recall@k、full_hit、gap_accuracy、leak_count、denied_correct）+ 历史入口 + 运行评估按钮 + 13 行逐题结果表（题目、身份、实际、命中证据、结果、原因）；未通过行用 error 徽标。

### 3.6 规格包与工作流

- 规格包列表 `/specs`：侧栏按状态筛选（全部 / 草稿 / 已确认 / 已作废，带计数）；列表行显示版本、需求标题、需求编号、状态徽标、创建人 / 确认人、时间；空态指引去需求详情发起。
- 规格包详情 `/specs/:id`：页头（需求编号、规格包 vN、状态、标题、查看需求 / 工作流运行按钮）；元数据表（内容哈希、工作流运行与 trace、创建、确认）；两步布局：
  - 工作流步骤时间线：分析 → 设计 → 评审，每次尝试保留状态、门禁、查询、证据、反馈与结构化输出；已作废版本整块淡化。
  - 规格包正文：用户故事、验收标准（AC1…）、接口契约（字段表 + 错误码表）、任务列表（T1…）、评审意见（verdict + 问题列表）、依据引用。
  - 底部确认区：草稿时 maintainer 及以上可点「确认并锁定」（先弹确认框），developer 禁用并提示「需要 maintainer 及以上角色」；已确认显示确认人与时间；已作废显示「同一需求有更新的已确认版本」。
- 需求详情：左侧原始需求与关联运行（含 workflow 运行），右侧「澄清结果」+「规格包」两张面板；规格包面板显示最新版本、确认人、哈希、版本数，以及「发起规格工作流」按钮（进行中禁用并提示「规格工作流进行中…」）。
- 运行详情：`kind=workflow` 的运行显示步骤时间线 + 底部「产物」按钮（打开抽屉显示规格包版本、内容哈希、状态与入口）与「查看规格包」；v1 的 code / clarify 运行视图保持不变。

## 4. 禁止项

- 不使用浏览器原生 `<select>`、`confirm()`、`alert()`、`prompt()`；下拉、确认框、提示一律用 `ui.tsx` 中的自绘组件。
- 不使用 emoji 作为图标；图标统一用 Phosphor Icons（`@phosphor-icons/react` 或原型里的 `@phosphor-icons/web`）。
- 不在组件与页面里硬编码色值；一律使用 CSS 变量，需要透明度时用 `color-mix()`。
- 不滥用渐变：业务页面不使用渐变背景或渐变文字；门户页已有的装饰性标题是唯一例外。
- 不在任何文案、注释、文档中出现「教学」「仿真」字样。
- 不用业务状态色做装饰；悬停不做位移、缩放；不给非交互元素加可点击的光标。
- 不在前端展示原始密钥、口令或高角色文档的标题与正文；脱敏由后端完成，前端只渲染 `redacted: true` 的占位。

## 5. 新页面自查清单

- [ ] 所有颜色、圆角、间距来自令牌，明暗主题都看过。
- [ ] 页头有 H1 + 一句说明；主操作最多一个；无权限时按钮禁用并写明原因。
- [ ] 有加载、空态、错误三种状态；错误信息来自 `{"error":{"code","message"}}`。
- [ ] 列表行、徽标、侧栏、抽屉复用现有组件类，不新造近似样式。
- [ ] 没有原生控件、emoji 图标、硬编码色值、渐变与禁用字样。
- [ ] 键盘可达：Tab 焦点可见，菜单与自绘控件支持 Esc，图标按钮有 `aria-label`。
