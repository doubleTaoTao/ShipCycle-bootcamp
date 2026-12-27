/* ShipCycle 需求看板改版原型：外壳、看板、快速查看、详情与模拟操作。
 * 纯前端演示，数据都在内存里；刷新即还原。 */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const NOW = Date.now();
  const ago = m => new Date(NOW - m * 60000).toISOString();
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ph = (name, cls = '') => `<i class="ph ${cls} ph-${name}" aria-hidden="true"></i>`;

  /* ───────── 身份、项目与权限 ───────── */
  const USERS = {
    henry: { login: 'henry', name: 'Henry', initial: 'H' },
    oliver: { login: 'oliver', name: 'Oliver', initial: 'O' },
    daniel: { login: 'daniel', name: 'Daniel', initial: 'D' },
    guest: { login: 'guest', name: 'Guest', initial: 'G' },
  };
  const ROLES = ['viewer', 'developer', 'maintainer', 'owner'];
  const PROJECTS = [
    { key: 'PAY', name: '支付中心', color: '#0E7C74', roles: { henry: 'owner', oliver: 'maintainer', daniel: 'developer' } },
    { key: 'MALL', name: '商城', color: '#2F6FD6', roles: { henry: 'owner', oliver: 'maintainer' } },
    { key: 'LOG', name: '物流', color: '#8A5A12', roles: { henry: 'owner', daniel: 'developer' } },
  ];
  const roleOf = key => PROJECTS.find(p => p.key === key)?.roles[S.user] || null;
  const rank = r => (r ? ROLES.indexOf(r) : -1);

  /* ───────── 看板数据 ───────── */
  const STAGES = {
    decision: { label: '待决定', hint: '澄清 · 发起 · 失败 · 转人工', icon: 'question' },
    working: { label: '处理中', hint: 'AI 澄清 · 规格工作流 · 代码运行', icon: 'pulse' },
    review: { label: '待评审', hint: '采纳 · 确认 · 代码评审', icon: 'seal-check' },
    delivery: { label: '已交付', hint: '代码评审通过后进入此栏', icon: 'rocket-launch' },
  };
  const LANE_ORDER = ['decision', 'working', 'review', 'delivery'];
  const PATH_LABELS = ['登记需求', 'AI 澄清', '采纳澄清', '规格工作流', '确认规格包', '代码运行', '人工评审', '合并与部署'];
  const TONE_ICON = { accent: 'pencil-simple', warn: 'question', error: 'warning-circle', info: 'pulse', success: 'check', neutral: 'clock' };
  const SPEC_LABEL = { draft: '草稿', confirmed: '已确认', superseded: '已作废' };
  const RUN_LABEL = { executing: '执行中', awaiting_review: '待评审', failed: '失败', handed_off: '已转人工', succeeded: '已完成', cancelled: '已取消' };
  const RUN_TONE = { executing: 'info', awaiting_review: 'accent', failed: 'error', handed_off: 'warn', succeeded: 'success', cancelled: 'neutral' };
  const CI_LABEL = { pending: 'CI 检查中', pass: 'CI 通过', fail: 'CI 失败' };
  const CI_TONE = { pending: 'info', pass: 'success', fail: 'error' };
  const RUNNER_OPTIONS = [
    { value: 'harness', label: 'HarnessRunner（DeepSeek · 默认）', desc: '通过工具循环生成代码，支持 ruff / pytest / 契约关卡' },
    { value: 'cli-dsh', label: 'CliExecutor · dsh', desc: 'DeepSeek Harness CLI，子进程驱动，读 JSONL 事件流' },
    { value: 'cli-codex', label: 'CliExecutor · codex', desc: 'OpenAI Codex CLI，子进程驱动，读 JSONL 事件流' },
  ];

  const N = code => ({ code, ...({
    clarify: { label: '待澄清', tone: 'warn', hint: '先整理问题与目标，再发起 AI 澄清', minRole: 'developer' },
    retry_clarify: { label: '澄清未通过 · 2 处', tone: 'error', hint: '输出不符合 Schema，修正后重新澄清', minRole: 'developer' },
    accept_clarification: { label: '待采纳澄清', tone: 'accent', hint: '逐条确认验收标准与任务', minRole: 'developer' },
    confirm_spec: { label: '待确认规格包 v2', tone: 'accent', hint: '确认后锁定，旧版本作废', minRole: 'maintainer' },
    start_workflow: { label: '待发起规格工作流', tone: 'accent', hint: '分析 → 设计 → 评审 生成规格包草稿', minRole: 'developer' },
    retry_workflow: { label: '规格工作流未通过', tone: 'error', hint: '门禁未通过，查看步骤后重新发起', minRole: 'developer' },
    start_code: { label: '待发起代码运行', tone: 'accent', hint: '基于已确认的规格包执行代码任务', minRole: 'developer' },
    retry_code: { label: '代码运行失败', tone: 'error', hint: '验证未通过，查看原因后重新发起', minRole: 'developer' },
    resolve_handoff: { label: '已转人工', tone: 'warn', hint: '自动循环已停止，转由人工判断', minRole: 'developer' },
    watch_run: { label: '处理中', tone: 'info', hint: '机器在跑，无需操作', minRole: 'viewer' },
    review_run: { label: '待评审', tone: 'accent', hint: '核对 Diff、Eval 与验证结果', minRole: 'developer' },
    none: { label: '已完成', tone: 'success', hint: '全部节点已完成', minRole: 'viewer' },
  })[code] });

  const items = [
    { num: 'PAY-24', project: 'PAY', title: '退款金额不能超过原订单金额', raw: '退款金额不能超过原订单金额，超出部分要拦截并提示。', status: 'pending', owner: 'daniel', createdBy: 'daniel', createdMin: 25, updatedMin: 25, stage: 'decision', phase: 1, next: N('clarify'), notes: { 0: 'Daniel · 25 分钟前' } },
    { num: 'PAY-21', project: 'PAY', title: '支付回调重复通知导致重复入账', raw: '渠道重复推送支付成功通知时，账务出现重复入账，需要幂等处理。', status: 'pending', owner: 'daniel', createdBy: 'daniel', createdMin: 190, updatedMin: 180, stage: 'decision', phase: 1, next: N('retry_clarify'), run: { number: 'PAY-R-33', kind: 'clarify', state: 'failed', text: '澄清' }, notes: { 0: 'Daniel · 3 小时前', 1: 'PAY-R-33 · 未通过' } },
    { num: 'PAY-19', project: 'PAY', title: '对账单导出缺少退款流水', raw: '商户导出的日对账单里没有退款流水，财务对账时差额对不上。', status: 'pending', owner: 'oliver', createdBy: 'oliver', createdMin: 1500, updatedMin: 1010, stage: 'review', phase: 2, next: N('accept_clarification'), run: { number: 'PAY-R-30', kind: 'clarify', state: 'awaiting_review', text: '澄清' }, notes: { 0: 'Oliver · 昨天 16:20', 1: 'PAY-R-30 · 昨天 16:40' }, acceptance: ['对账单导出的流水包含退款类型记录', '退款流水金额记为负数并带原订单号', '导出字段顺序与现有对账单保持一致'], tasks: ['T1 导出查询补上退款流水类型', 'T2 补充退款流水导出测试'] },
    { num: 'PAY-17', project: 'PAY', title: '订单取消后释放预占', raw: '订单取消后应释放关联的库存与额度预占，目前预占要等超时才释放。', status: 'clarified', owner: 'daniel', createdBy: 'daniel', createdMin: 2900, updatedMin: 185, stage: 'review', phase: 4, next: N('confirm_spec'), spec: { version: 2, status: 'draft', createdBy: 'Daniel' }, run: { number: 'PAY-R-31', kind: 'workflow', state: 'awaiting_review', text: '规格工作流' }, notes: { 0: 'Daniel · 2 天前', 1: 'PAY-R-18 · 2 天前', 2: 'Daniel · 2 天前', 3: 'PAY-R-31 · 昨天 18:02' }, acceptance: ['订单取消成功后 1 秒内释放全部预占', '重复取消不重复释放，也不报错', '预占已核销时释放接口返回 409 并说明原因'], tasks: ['T1 取消流程末尾调用预占释放服务', 'T2 释放接口增加幂等键校验', 'T3 补充并发取消的集成测试'] },
    { num: 'PAY-15', project: 'PAY', title: '优惠券叠加规则变更', raw: '满减券和折扣券需要支持叠加，但总优惠不能超过订单金额的 80%。', status: 'clarified', owner: 'oliver', createdBy: 'daniel', createdMin: 1600, updatedMin: 1450, stage: 'decision', phase: 3, next: N('start_workflow'), notes: { 0: 'Daniel · 昨天 10:05', 1: 'PAY-R-26 · 昨天 10:20', 2: 'Daniel · 昨天 10:31' }, acceptance: ['满减券与折扣券可同时使用', '总优惠金额封顶为订单金额的 80%'], tasks: ['T1 调整优惠计算顺序', 'T2 增加封顶校验'] },
    { num: 'PAY-12', project: 'PAY', title: '商户结算周期配置', raw: '不同商户需要配置 T+1 / T+7 的结算周期，到期自动发起结算。', status: 'active', owner: 'daniel', createdBy: 'henry', createdMin: 4300, updatedMin: 1, stage: 'working', phase: 5, next: { code: 'watch_run', label: '代码运行 · 修复 1/3', tone: 'info', hint: '执行 → 验证 → 修复 自动循环', minRole: 'viewer' }, run: { number: 'PAY-R-35', kind: 'code', state: 'executing', cycle: 2, max: 3, text: '代码任务' }, ci: 'pending', spec: { version: 1, status: 'confirmed', confirmedBy: 'Oliver' }, notes: { 0: 'Henry · 3 天前', 1: 'PAY-R-20 · 3 天前', 2: 'Henry · 3 天前', 3: 'PAY-R-22 · 2 天前', 4: 'Oliver · 2 天前' } },
    { num: 'PAY-11', project: 'PAY', title: '支付渠道限额配置接口', raw: '提供按渠道、按商户维度配置单笔和单日限额的接口。', status: 'clarified', owner: 'oliver', createdBy: 'oliver', createdMin: 1900, updatedMin: 2, stage: 'working', phase: 3, next: { code: 'watch_run', label: '规格工作流 · 设计 2/3', tone: 'info', hint: '分析 → 设计 → 评审 依次通过门禁', minRole: 'viewer' }, run: { number: 'PAY-R-36', kind: 'workflow', state: 'executing', stepIndex: 2, stepTotal: 3, text: '规格工作流' }, notes: { 0: 'Oliver · 昨天 14:10', 1: 'PAY-R-25 · 昨天 14:22', 2: 'Oliver · 昨天 14:30' } },
    { num: 'PAY-09', project: 'PAY', title: '退款接口返回错误码统一', raw: '退款接口在不同失败场景下返回的错误码不一致，需要统一到新的错误码表。', status: 'active', owner: 'daniel', createdBy: 'daniel', createdMin: 3100, updatedMin: 1000, stage: 'review', phase: 6, next: N('review_run'), ci: 'pass', run: { number: 'PAY-R-34', kind: 'code', state: 'awaiting_review', text: '代码任务', runner: 'cli-dsh', changes: { branch: 'ai/run-PAY-R-34', commit: 'fake-4f8a2c91b0d7', pr_url: 'fake://pulls/27', files: ['pay/refund_error_codes.py', 'tests/test_refund_error_codes.py', 'pay/webhook_log.py'], reverted: ['pay/webhook_log.py'], patch: 'diff --git a/pay/refund_error_codes.py b/pay/refund_error_codes.py\n--- a/pay/refund_error_codes.py\n+++ b/pay/refund_error_codes.py\n@@ -12,6 +12,9 @@\n class RefundErrorCodes:\n+    INVALID_AMOUNT = "E4012"\n+    DUPLICATE_REFUND = "E4013"\n+    CHANNEL_TIMEOUT = "E4014"' } }, spec: { version: 1, status: 'confirmed', confirmedBy: 'Oliver' }, notes: { 0: 'Daniel · 3 天前', 1: 'PAY-R-19 · 3 天前', 2: 'Daniel · 3 天前', 3: 'PAY-R-23 · 2 天前', 4: 'Oliver · 2 天前', 5: 'PAY-R-34 · 昨天 16:30' } },
    { num: 'PAY-07', project: 'PAY', title: '交易流水分页查询优化', raw: '交易流水超过百万行后，分页查询在深翻页时明显变慢。', status: 'active', owner: 'oliver', createdBy: 'oliver', createdMin: 5600, updatedMin: 1480, stage: 'decision', phase: 5, next: N('retry_code'), run: { number: 'PAY-R-29', kind: 'code', state: 'failed', text: '代码任务' }, ci: 'fail', spec: { version: 1, status: 'confirmed', confirmedBy: 'Oliver' }, notes: { 0: 'Oliver · 4 天前', 1: 'PAY-R-17 · 4 天前', 2: 'Oliver · 4 天前', 3: 'PAY-R-21 · 3 天前', 4: 'Oliver · 3 天前' } },
    { num: 'PAY-14', project: 'PAY', title: '账务日切任务超时', raw: '日切任务在账务高峰期经常超过 30 分钟，导致次日对账延迟。', status: 'pending', owner: 'daniel', createdBy: 'daniel', createdMin: 1700, updatedMin: 1500, stage: 'decision', phase: 1, next: N('resolve_handoff'), run: { number: 'PAY-R-27', kind: 'clarify', state: 'handed_off', text: '澄清', stop: '结构校验未通过，转人工' }, notes: { 0: 'Daniel · 昨天 08:40', 1: 'PAY-R-27 · 已转人工' } },
    { num: 'PAY-05', project: 'PAY', title: '退款成功后回写可退余额', raw: '退款成功后要把订单可退余额回写，避免重复退款。', status: 'done', owner: 'daniel', createdBy: 'daniel', createdMin: 6200, updatedMin: 800, stage: 'delivery', phase: 7, next: N('none'), run: { number: 'PAY-R-16', kind: 'code', state: 'succeeded', text: '代码任务' }, spec: { version: 1, status: 'confirmed', confirmedBy: 'Oliver' }, notes: { 0: 'Daniel · 5 天前', 1: 'PAY-R-11 · 5 天前', 2: 'Daniel · 5 天前', 3: 'PAY-R-13 · 4 天前', 4: 'Oliver · 4 天前', 5: 'PAY-R-16 · 昨天', 6: 'Daniel · 昨天' } },

    { num: 'MALL-08', project: 'MALL', title: '购物车合并结算', raw: '支持勾选多个店铺的商品后合并结算，运费按店铺分别计算。', status: 'clarified', owner: 'oliver', createdBy: 'oliver', createdMin: 900, updatedMin: 800, stage: 'decision', phase: 3, next: N('start_workflow'), notes: { 0: 'Oliver · 昨天 09:00', 1: 'MALL-R-12 · 昨天 09:10', 2: 'Oliver · 昨天 09:20' }, acceptance: ['多店铺商品可一次提交结算', '运费按店铺分别计算并展示'], tasks: ['T1 拆分结算单按店铺聚合'] },
    { num: 'MALL-05', project: 'MALL', title: '优惠券与会员价叠加', raw: '会员价商品在结算时也可以使用优惠券。', status: 'active', owner: 'henry', createdBy: 'henry', createdMin: 2600, updatedMin: 400, stage: 'review', phase: 6, next: N('review_run'), run: { number: 'MALL-R-15', kind: 'code', state: 'awaiting_review', text: '代码任务' }, spec: { version: 1, status: 'confirmed', confirmedBy: 'Oliver' }, notes: { 0: 'Henry · 2 天前', 1: 'MALL-R-09 · 2 天前', 2: 'Henry · 2 天前', 3: 'MALL-R-10 · 2 天前', 4: 'Oliver · 昨天', 5: 'MALL-R-15 · 6 小时前' } },

    { num: 'LOG-03', project: 'LOG', title: '运单轨迹批量导入', raw: '承运商给的轨迹文件需要支持批量导入，单次最多 5 万条。', status: 'pending', owner: 'daniel', createdBy: 'daniel', createdMin: 70, updatedMin: 70, stage: 'decision', phase: 1, next: N('clarify'), notes: { 0: 'Daniel · 1 小时前' } },
  ];

  /* ───────── 会话状态 ───────── */
  const S = {
    user: localStorage.getItem('scp.user') || 'daniel',
    project: localStorage.getItem('scp.project') || 'PAY',
    collapsed: localStorage.getItem('scp.collapsed') === '1',
    view: localStorage.getItem('scp.view') === 'list' ? 'list' : 'board',
    q: '', mine: false, assignee: 'all', stage: 'all',
    mobileStage: 'decision',
    path: '/requirements', openNum: null, animate: true,
  };
  const pageOf = p => (PROJECTS.find(x => x.key === p) || PROJECTS[0]);

  /* ───────── 派生 ───────── */
  const can = minRole => rank(roleOf(S.project)) >= rank(minRole || 'viewer');
  function actionable(it) {
    const r = roleOf(it.project);
    return rank(r) >= rank(it.next.minRole || 'viewer');
  }
  function summarize(list) {
    const c = { decision: 0, working: 0, review: 0, delivery: 0, actionable: 0, error: 0 };
    list.forEach(it => {
      c[it.stage]++;
      if ((it.stage === 'decision' || it.stage === 'review') && actionable(it)) c.actionable++;
      if (it.stage === 'decision' && (it.next.tone === 'error' || it.next.code === 'resolve_handoff')) c.error++;
    });
    return c;
  }
  const projectItems = key => items.filter(it => it.project === key);
  const agoText = m => (m < 1 ? '刚刚' : m < 60 ? `${m} 分钟前` : m < 1440 ? `${Math.floor(m / 60)} 小时前` : `${Math.floor(m / 1440)} 天前`);
  function runBadge(run) {
    const st = run.state || 'executing';
    const tone = RUN_TONE[st] || 'neutral';
    const glyph = st === 'executing' ? '<span class="lamp"></span>' : ph(TONE_ICON[tone] || 'clock');
    return `<span class="badge" data-tone="${tone}" data-size="sm">${glyph}${RUN_LABEL[st] || st}</span>`;
  }
  function ciBadge(it, size = 'sm') {
    const ci = it.ci;
    if (!ci) return '';
    const tone = CI_TONE[ci] || 'neutral';
    const glyph = ci === 'pending' ? '<span class="lamp"></span>' : ph(ci === 'pass' ? 'check-circle' : 'warning-circle');
    return `<span class="badge badge-ci" data-tone="${tone}" data-size="${size}">${glyph}${CI_LABEL[ci] || ci}</span>`;
  }
  function badge(it, size = 'sm') {
    const t = it.next.tone;
    const glyph = t === 'info' ? '<span class="lamp"></span>' : ph(TONE_ICON[t] || 'clock');
    return `<span class="badge" data-tone="${t}" data-size="${size}">${glyph}${esc(it.next.label)}</span>`;
  }
  function ownerHTML(login, sm = true) {
    const u = USERS[login] || { name: login || '—', initial: '?' };
    return `<span class="owner"><span class="avatar ${sm ? 'sm' : ''}">${esc(u.initial)}</span><span>${esc(u.name)}</span></span>`;
  }
  function pathOf(it) {
    return PATH_LABELS.map((label, i) => {
      const notes = it.notes || {};
      let state; let detail = '';
      if (i < it.phase) { state = 'done'; detail = notes[i] || ''; }
      else if (i === it.phase) {
        state = 'current';
        detail = it.next.hint;
        if (it.next.minRole && it.next.minRole !== 'viewer' && !actionable(it)) detail += ` · 需要 ${it.next.minRole} 及以上`;
      } else {
        const lock = i === 6 || i === 7 ? '后续版本开放' : '';
        state = lock ? 'locked' : 'todo';
        detail = lock;
      }
      return { label, state, detail };
    });
  }
  let runSeq = 36;
  const nextRunNo = () => `${S.project}-R-${++runSeq}`;

  /* ───────── 动作 ───────── */
  const ACTIONS = {
    clarify: { icon: 'magic-wand', label: 'AI 澄清', sim: 'clarify' },
    retry_clarify: { icon: 'arrow-clockwise', label: '重新澄清', sim: 'clarify' },
    accept_clarification: { icon: 'check-square-offset', label: '去采纳', go: it => `#/requirements/${it.num}` },
    start_workflow: { icon: 'scroll', label: '发起规格工作流', sim: 'workflow' },
    retry_workflow: { icon: 'arrow-clockwise', label: '重新发起规格工作流', sim: 'workflow' },
    confirm_spec: { icon: 'seal-check', label: '查看并确认规格包', go: it => `#/specs/${it.num}` },
    start_code: { icon: 'code', label: '发起代码运行', go: it => { openCodeTaskModal(it); return null; } },
    retry_code: { icon: 'arrow-clockwise', label: '重新发起代码运行', go: it => { openCodeTaskModal(it); return null; } },
    resolve_handoff: { icon: 'arrow-right', label: '去处理', go: it => `#/runs/${it.run?.number || ''}` },
    watch_run: { icon: 'arrow-right', label: '查看运行', go: it => `#/runs/${it.run?.number || ''}` },
    review_run: { icon: 'arrow-right', label: '查看运行', go: it => `#/runs/${it.run?.number || ''}` },
    none: { icon: 'check', label: '已完成', go: () => null },
  };
  const handoffLabel = kind => (kind === 'workflow' ? '去处理规格' : kind === 'code' ? '去处理代码' : kind === 'clarify' ? '去处理澄清' : '去处理');
  const actionFor = it => {
    const base = ACTIONS[it.next.code] || ACTIONS.none;
    if (it.next.code === 'resolve_handoff') return { ...base, label: handoffLabel(it.run?.kind) };
    return base;
  };

  function actionButton(it, cls = '') {
    const a = actionFor(it);
    const dis = !actionable(it);
    return `<button class="btn btn-primary ${cls}" type="button" data-action="${esc(it.next.code)}" data-num="${esc(it.num)}"${dis ? ' disabled aria-describedby="why-' + esc(it.num) + '"' : ''}>${ph(a.icon)}${esc(a.label)}</button>`;
  }

  function simulate(it, kind) {
    if (kind === 'clarify') {
      const runNo = nextRunNo();
      it.stage = 'working'; it.phase = 1; it.updatedMin = 0;
      it.run = { number: runNo, kind: 'clarify', state: 'executing', text: '澄清' };
      it.next = { code: 'watch_run', label: 'AI 澄清中', tone: 'info', hint: 'AI 正在整理用户故事、验收标准与任务', minRole: 'viewer' };
      refreshAll(); toast('已发起 AI 澄清');
      setTimeout(() => {
        it.status = 'pending'; it.stage = 'review'; it.phase = 2; it.updatedMin = 0;
        it.run.state = 'awaiting_review';
        it.next = N('accept_clarification');
        it.notes = { ...(it.notes || {}), 1: `${runNo} · 刚刚` };
        if (it.next.code === 'accept_clarification') it.next = { code: 'accept_clarification', label: '待采纳澄清', tone: 'accent', hint: '逐条确认验收标准与任务', minRole: 'developer' };
        refreshAll(); toast('澄清完成，待你采纳'); announce();
      }, 2400);
      return;
    }
    if (kind === 'workflow') {
      const runNo = nextRunNo();
      it.stage = 'working'; it.phase = 3; it.updatedMin = 0;
      it.run = { number: runNo, kind: 'workflow', state: 'executing', stepIndex: 1, stepTotal: 3, text: '规格工作流' };
      it.next = { code: 'watch_run', label: '规格工作流 · 分析 1/3', tone: 'info', hint: '分析 → 设计 → 评审 依次通过门禁', minRole: 'viewer' };
      refreshAll(); toast('已发起规格工作流');
      const ticks = [[2200, 'design', 2, '设计'], [4400, 'review', 3, '评审']];
      ticks.forEach(([ms, step, idx, name]) => setTimeout(() => {
        if (!it.run || it.run.number !== runNo) return;
        it.run.step = step; it.run.stepIndex = idx;
        it.next = { ...it.next, label: `规格工作流 · ${name} ${idx}/3` };
        refreshAll();
      }, ms));
      setTimeout(() => {
        if (!it.run || it.run.number !== runNo) return;
        const version = (it.spec?.version || 0) + 1;
        it.stage = 'review'; it.phase = 4; it.updatedMin = 0;
        it.run.state = 'awaiting_review'; delete it.run.stepIndex;
        it.spec = { version, status: 'draft', createdBy: USERS[it.owner]?.name || 'Codex' };
        it.next = { code: 'confirm_spec', label: `待确认规格包 v${version}`, tone: 'accent', hint: '确认后锁定，旧版本作废', minRole: 'maintainer' };
        it.notes = { ...(it.notes || {}), 3: `${runNo} · 刚刚` };
        refreshAll(); toast(`规格包 v${version} 草稿已生成`); announce();
      }, 6600);
      return;
    }
    if (kind === 'code') {
      const runNo = nextRunNo();
      it.stage = 'working'; it.phase = 5; it.updatedMin = 0; it.status = 'active';
      it.run = { number: runNo, kind: 'code', state: 'executing', cycle: 1, max: 3, text: '代码任务', runner: S.pendingRunner || 'harness' };
      it.ci = 'pending';
      it.next = { code: 'watch_run', label: '代码运行 · 执行中 1/3', tone: 'info', hint: '执行 → 验证 → CI 门禁 → 修复 自动循环', minRole: 'viewer' };
      refreshAll(); toast('已创建代码任务'); announce();
      setTimeout(() => {
        if (!it.run || it.run.number !== runNo) return;
        it.stage = 'review'; it.phase = 6; it.updatedMin = 0;
        it.run.state = 'awaiting_review'; delete it.run.cycle;
        it.ci = 'pass';
        it.run.changes = { branch: `ai/run-${runNo}`, commit: 'fake-9c2e71ab04f3', pr_url: 'fake://pulls/' + (runSeq % 97 + 2), files: ['pay/feature.py', 'tests/test_feature.py'], reverted: [], patch: 'diff --git a/pay/feature.py b/pay/feature.py\n--- a/pay/feature.py\n+++ b/pay/feature.py\n@@ -1,3 +1,5 @@\n+def new_handler():\n+    return "ok"' };
        it.next = N('review_run');
        it.notes = { ...(it.notes || {}), 5: `${runNo} · 刚刚` };
        refreshAll(); toast('代码运行待评审'); announce();
      }, 3200);
    }
  }

  function doAction(btn) {
    const it = items.find(x => x.num === btn.dataset.num);
    if (!it || !actionable(it)) return;
    const a = actionFor(it);
    if (a.sim) {
      closeSheet();
      btn.classList.add('loading');
      simulate(it, a.sim);
      return;
    }
    if (it.next.code === 'accept_clarification') {
      /* 已在该需求详情页：直接完成采纳；否则先跳到详情页逐条核对 */
      const target = `#/requirements/${it.num}`;
      closeSheet();
      if (location.hash === target) acceptClarification(it); else location.hash = target;
      return;
    }
    if (a.go) {
      const result = a.go(it);
      if (result === null) {
        /* modal opened by go() handler */
        S.pendingCodeNum = it.num;
        return;
      }
      closeSheet();
      if (location.hash === result) render(); else location.hash = result;
    }
  }
  function acceptClarification(it) {
    if (it.status !== 'pending') return;
    it.status = 'clarified'; it.phase = 3; it.updatedMin = 0;
    if (it.run) it.run.state = 'succeeded';
    it.next = { ...N('start_workflow') };
    it.notes = { ...(it.notes || {}), 2: `${USERS[S.user].name} · 刚刚` };
    refreshAll(); toast('已采纳澄清结果'); announce();
  }

  /* ───────── 外壳：导航、顶栏、底栏 ───────── */
  function navHTML() {
    const sm = summarize(projectItems(S.project));
    const role = roleOf(S.project);
    const live = projectItems(S.project).filter(it => it.stage === 'working').length;
    const is = p => (S.path.startsWith(p) ? ' active' : '');
    const mine = PROJECTS.filter(p => rank(p.roles[S.user]) >= 0);
    return `
      <a class="brand" href="#/requirements" aria-label="ShipCycle 首页"><span class="brand-mark">${ph('arrows-clockwise', 'ph-fill')}</span><span class="brand-name">ShipCycle<small>交付工作台</small></span></a>
      <div class="nav-group">
        <p class="nav-label">工作</p>
        <a class="nav-item${is('/requirements')}" href="#/requirements" data-tip="需求看板">${ph('columns')}<span class="lbl">需求看板</span>${sm.actionable ? `<span class="nav-count hot" aria-label="待你决定 ${sm.actionable} 条">${sm.actionable}</span>` : ''}</a>
        <a class="nav-item${is('/assistant')}" href="#/assistant" data-tip="研发助理">${ph('chat-circle-dots')}<span class="lbl">研发助理</span></a>
        <a class="nav-item${is('/runs')}" href="#/runs" data-tip="运行">${ph('pulse')}<span class="lbl">运行</span>${live ? `<span class="nav-count" aria-label="进行中 ${live} 个"><span class="lamp"></span>${live}</span>` : ''}</a>
      </div>
      <div class="nav-group">
        <p class="nav-label">资产</p>
        <a class="nav-item${is('/specs')}" href="#/specs" data-tip="规格包">${ph('scroll')}<span class="lbl">规格包</span></a>
        <a class="nav-item${is('/knowledge')}" href="#/knowledge" data-tip="知识库">${ph('book-open-text')}<span class="lbl">知识库</span></a>
      </div>
      <div class="nav-group">
        <p class="nav-label">项目</p>
        ${mine.length ? mine.map(p => `<a class="nav-item${S.project === p.key && S.path.startsWith('/requirements') ? ' active' : ''}" href="#/projects/${p.key}" data-tip="${p.key} · ${esc(p.name)}" data-project="${p.key}"><span class="nav-dot" style="--dot:${p.color}"></span><span class="lbl">${p.key}</span><span class="role">${p.roles[S.user]}</span>${S.project === p.key ? ph('check', 'ph-check') : ''}</a>`).join('') : `<p class="lane-hint" style="margin:4px 10px">你还没有加入任何项目</p>`}
      </div>
      <div class="nav-spacer"></div>
      <div class="nav-group nav-foot">
        <a class="nav-item${is('/roadmap')}" href="#/roadmap" data-tip="功能地图">${ph('map-trifold')}<span class="lbl">功能地图</span></a>
        <button class="nav-item" type="button" data-theme-toggle data-tip="切换主题">${ph(theme() === 'dark' ? 'sun' : 'moon')}<span class="lbl">${theme() === 'dark' ? '浅色主题' : '深色主题'}</span></button>
      </div>`;
  }
  const theme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    localStorage.setItem('scp.theme', JSON.stringify(t));
    $('meta[name=theme-color]').setAttribute('content', t === 'dark' ? '#0D1114' : '#E7EEEC');
    render();
  }

  function topbarHTML() {
    const me = USERS[S.user];
    const role = roleOf(S.project);
    const proj = pageOf(S.project);
    let crumbs;
    if (S.path === '/requirements') crumbs = `<a href="#/projects/${proj.key}">${proj.key}</a>${ph('caret-right')}<b>需求看板</b>`;
    else if (S.path.startsWith('/requirements/')) crumbs = `<a href="#/requirements">需求看板</a>${ph('caret-right')}<b>${esc(S.path.split('/')[2])}</b>`;
    else crumbs = `<a href="#/projects/${proj.key}">${proj.key}</a>${ph('caret-right')}<b>${pageTitle(S.path)}</b>`;
    return `
      <button class="icon-btn" id="collapseBtn" type="button" data-collapse aria-label="${S.collapsed ? '展开侧栏' : '收起侧栏'}" title="${S.collapsed ? '展开侧栏' : '收起侧栏'}">${ph('sidebar-simple')}</button>
      <nav class="crumbs" aria-label="面包屑">${crumbs}</nav>
      <div class="top-right">
        <div class="menu-anchor">
          <button class="idbtn" type="button" data-id-toggle aria-haspopup="menu" aria-expanded="false" aria-label="切换开发身份，当前 ${me.name}">
            <span class="avatar">${me.initial}</span><span class="who">${me.name}</span><small class="who">${proj.key} · ${role || '非成员'}</small>${ph('caret-down', 'caret')}
          </button>
          <div class="menu" id="idMenu" role="menu" hidden>
            <div class="menu-note">${ph('flask')}开发身份 · 正式鉴权上线后替换</div>
            ${Object.values(USERS).map(u => {
              const r = proj.roles[u.login];
              return `<button class="menu-item" type="button" role="menuitemradio" aria-checked="${u.login === S.user}" data-user="${u.login}"><span class="avatar sm">${u.initial}</span>${u.name}<small>${r ? `${proj.key} · ${r}` : '非成员'}</small>${u.login === S.user ? ph('check', 'ph-check') : ''}</button>`;
            }).join('')}
          </div>
        </div>
      </div>`;
  }
  function pageTitle(p) {
    if (p.startsWith('/projects/')) return p.split('/')[2];
    if (p.startsWith('/runs')) return p === '/runs' ? '运行' : `运行 ${p.split('/')[2]}`;
    if (p.startsWith('/specs')) return p === '/specs' ? '规格包' : '规格包 ' + p.split('/')[2];
    const map = { '/assistant': '研发助理', '/knowledge': '知识库', '/roadmap': '功能地图' };
    return map[p] || '工作台';
  }
  function tabbarHTML() {
    const is = p => (S.path.startsWith(p) ? ' active' : '');
    return `
      <a class="${is('/requirements')}" href="#/requirements">${ph('columns')}看板</a>
      <a class="${is('/assistant')}" href="#/assistant">${ph('chat-circle-dots')}助理</a>
      <a class="${is('/runs')}" href="#/runs">${ph('pulse')}运行</a>
      <button type="button" data-id-toggle-mobile>${ph('user-circle')}身份</button>`;
  }

  /* ───────── 看板页 ───────── */
  function filteredItems() {
    let list = projectItems(S.project);
    list = list.filter(it => (!S.q || `${it.num} ${it.title}`.toLowerCase().includes(S.q.toLowerCase())));
    if (S.assignee === 'me') list = list.filter(it => it.owner === S.user);
    else if (S.assignee !== 'all') list = list.filter(it => it.owner === S.assignee);
    if (S.mine) list = list.filter(actionable);
    return list;
  }
  const hasFilter = () => !!(S.q || S.mine || S.assignee !== 'all');

  function signalHTML() {
    const all = projectItems(S.project);
    const sm = summarize(all);
    const sig = (key, label, n, tone) => `<button class="sig${key === 'mine' && S.mine ? ' on' : ''}${key === 'working' && S.stage === 'working' ? ' on' : ''}" type="button" data-sig="${key}" data-tone="${tone}" aria-pressed="${key === 'mine' ? S.mine : S.stage === key}">${tone === 'info' ? '<span class="lamp" style="color:var(--info)"></span>' : '<span class="dot"></span>'}${label} <b>${n}</b></button>`;
    return `<div class="signal" aria-label="当前工作概览">
      <strong>${ph('activity')}当前工作</strong>
      <div class="signal-list">
        ${sig('mine', '待你决定', sm.actionable, 'warn')}
        ${sig('working', '处理中', sm.working, 'info')}
        ${sig('review', '待评审', sm.review, 'accent')}
        ${sm.error ? sig('error', '失败或转人工', sm.error, 'error') : ''}
      </div>
      <button class="signal-link" type="button" data-sig="mine-link">只看待我决定 ${ph('arrow-up-right')}</button>
    </div>`;
  }

  function cardHTML(it) {
    const locked = !actionable(it);
    let flag = '';
    if (locked) flag = `<span class="issue-flag locked" title="需要 ${esc(it.next.minRole)} 及以上">${ph('lock-simple')}</span>`;
    else if (it.stage === 'working') flag = `<span class="issue-flag running" title="机器处理中">${ph(it.run?.kind === 'workflow' ? 'scroll' : it.run?.kind === 'code' ? 'code' : 'magic-wand')}</span>`;
    let progress = '';
    if (it.stage === 'working' && it.run) {
      let pct = 0; let text = '';
      if (it.run.kind === 'workflow') { pct = (it.run.stepIndex / it.run.stepTotal) * 100; text = `步骤 ${it.run.stepIndex}/${it.run.stepTotal}`; }
      else if (it.run.kind === 'code') { pct = ((it.run.cycle || 1) / ((it.run.max || 3) + 1)) * 100; text = `修复 ${(it.run.cycle || 1) - 1}/${it.run.max || 3}`; }
      if (text) progress = `<span class="progress"><span class="progress-track"><span class="progress-fill" style="width:${pct}%"></span></span><span class="pct">${text}</span></span>`;
    }
    const aria = `${it.num} ${it.title}，${it.next.label}${locked ? `，需要 ${it.next.minRole} 及以上` : ''}，负责人 ${USERS[it.owner]?.name || it.owner}`;
    return `<button class="issue" type="button" data-open="${esc(it.num)}" aria-label="${esc(aria)}">
      <span class="issue-top"><span class="issue-id">${esc(it.num)} · ${esc(it.project)}</span><span class="issue-flags">${ciBadge(it)}${flag}</span></span>
      <strong class="issue-title">${esc(it.title)}</strong>
      ${badge(it)}
      ${locked && it.next.minRole !== 'viewer' ? `<span class="issue-req">${ph('lock-simple')}<span>需要 ${esc(it.next.minRole)} 及以上</span></span>` : ''}
      ${progress}
      <span class="issue-foot">${ownerHTML(it.owner)}<time>${agoText(it.updatedMin)}</time></span>
    </button>`;
  }

  function lanesHTML() {
    const list = filteredItems();
    const stage = S.stage;
    const stages = stage === 'all' ? LANE_ORDER : [stage];
    return `<div class="lanes${stage !== 'all' ? ' focus' : ''}">${stages.map(key => {
      const st = STAGES[key];
      const laneItems = list.filter(it => it.stage === key).sort((a, b) => {
        if (key === 'decision' && actionable(a) !== actionable(b)) return actionable(a) ? -1 : 1;
        return a.updatedMin - b.updatedMin;
      });
      let body;
      if (laneItems.length) body = laneItems.map(cardHTML).join('');
      else body = `<p class="lane-empty">${hasFilter() ? '没有符合条件的需求' : '这一栏暂时是空的'}</p>`;
      return `<section class="lane${key === S.mobileStage ? ' mobile-on' : ''}" data-stage="${key}" aria-label="${st.label}">
        <div class="lane-head">
          <button class="lane-name" type="button" data-lane="${key}" aria-pressed="${stage === key}" title="${stage === key ? '点击取消只看此栏' : '点击只看此栏'}">
            <span class="lane-ico">${ph(st.icon)}</span><h3>${st.label}</h3><span class="lane-count">${laneItems.length}</span>
          </button>
        </div>
        <p class="lane-hint">${st.hint}${hasFilter() ? ' · 已筛选' : ''}</p>
        <div class="lane-cards">${body}</div>
      </section>`;
    }).join('')}</div>`;
  }

  function listHTML() {
    const list = filteredItems().sort((a, b) => LANE_ORDER.indexOf(a.stage) - LANE_ORDER.indexOf(b.stage) || a.updatedMin - b.updatedMin);
    if (!list.length) return `<div class="panel list"><div class="list-empty">${emptyHTML('tray', '没有符合条件的需求', '调整搜索或筛选后再试')}</div></div>`;
    return `<div class="panel list">
      <div class="list-head"><span>编号</span><span>标题</span><span>当前栏</span><span>下一步</span><span class="c-owner">负责人</span><span style="text-align:right">更新</span></div>
      ${list.map(it => `<button class="list-row" type="button" data-open="${esc(it.num)}">
        <span class="mono faint c-num">${esc(it.num)}</span><span class="t1">${esc(it.title)}</span><span class="t2 c-stage">${STAGES[it.stage].label}</span>
        <span class="c-next">${badge(it)}${!actionable(it) && it.next.minRole !== 'viewer' ? ` <span class="faint" style="font-size:12px">需要 ${esc(it.next.minRole)} 及以上</span>` : ''}</span>
        <span class="c-owner">${ownerHTML(it.owner)}</span><time>${agoText(it.updatedMin)}</time>
      </button>`).join('')}
    </div>`;
  }

  const emptyHTML = (icon, title, text) => `<div class="empty"><span class="big">${ph(icon)}</span><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;

  function boardMainHTML() {
    const role = roleOf(S.project);
    const all = projectItems(S.project);
    if (!role) return `<div class="page page--wide"><div class="panel">${emptyHTML('lock-key', `你不是 ${S.project} 的成员`, '请联系项目 owner 把你加为成员，或切换开发身份')}</div></div>`;
    const head = `<div class="pagehead">
      <div><h1>需求看板</h1><p>${pageOf(S.project).name} · 一句话需求从澄清到交付，按「该谁动手」排列</p></div>
      <div class="actions">
        <button class="btn btn-icon" type="button" data-refresh aria-label="刷新" title="刷新">${ph('arrow-clockwise')}</button>
        <button class="btn btn-primary" type="button" data-new ${rank(role) < rank('developer') ? 'disabled' : ''}>${ph('plus')}新建需求</button>
      </div></div>`;
    const owners = Array.from(new Set(all.map(it => it.owner)));
    const selLabel = S.assignee === 'all' ? '全部负责人' : S.assignee === 'me' ? '我负责的' : (USERS[S.assignee]?.name || S.assignee);
    const selOpts = [['all', '全部负责人'], ['me', '我负责的'], ...owners.filter(o => o !== S.user).map(o => [o, USERS[o]?.name || o])];
    const activeFilters = hasFilter();
    const toolbar = `<div class="board-head">
      <div class="board-title"><h2>事项</h2><p id="boardCount">${all.length} 条 · ${pageOf(S.project).key}</p>
        <span id="filterSlot">${activeFilters ? `<span class="filter-tag">已筛选<button type="button" data-clear aria-label="清除筛选">${ph('x')}</button></span>` : ''}</span></div>
      <div class="toolbar">
        <label class="search">${ph('magnifying-glass')}<input class="input" id="q" type="search" data-search placeholder="搜索编号或标题" aria-label="搜索编号或标题" value="${esc(S.q)}"></label>
        <div class="select" id="assigneeSelect">
          <button class="select-btn" type="button" data-select-toggle aria-haspopup="listbox" aria-expanded="false"><span class="val">${esc(selLabel)}</span>${ph('caret-down')}</button>
          <div class="select-list" role="listbox" aria-label="按负责人筛选" hidden>
            ${selOpts.map(([v, l]) => `<button class="select-opt" type="button" role="option" aria-selected="${S.assignee === v}" data-assignee="${v}">${esc(l)}${S.assignee === v ? ph('check', 'ph-check') : ''}</button>`).join('')}
          </div>
        </div>
        <button class="toggle" type="button" data-mine-toggle aria-pressed="${S.mine}">${ph('funnel')}只看我能处理</button>
        <div class="seg" role="group" aria-label="视图切换">
          <button type="button" data-view="board" aria-label="看板视图" title="看板视图" aria-pressed="${S.view === 'board'}">${ph('columns')}</button>
          <button type="button" data-view="list" aria-label="列表视图" title="列表视图" aria-pressed="${S.view === 'list'}">${ph('list')}</button>
        </div>
      </div></div>`;
    const mobileStages = `<div class="mstages" role="group" aria-label="按阶段查看">${LANE_ORDER.map(k => {
      const n = all.filter(it => it.stage === k).length;
      return `<button type="button" data-mstage="${k}" aria-pressed="${S.mobileStage === k}">${STAGES[k].label}<b>${n}</b></button>`;
    }).join('')}</div>`;
    return `<div class="page page--wide">
      ${head}
      ${signalHTML()}
      ${toolbar}
      ${mobileStages}
      <div id="boardArea">${S.view === 'board' ? lanesHTML() : listHTML()}</div>
    </div>`;
  }
  function boardAreaHTML() {
    const list = filteredItems();
    const total = projectItems(S.project).length;
    const count = $('#boardCount');
    if (count) count.textContent = hasFilter() ? `${list.length} / ${total} 条 · ${S.project} · 已筛选` : `${total} 条 · ${S.project}`;
    return S.view === 'board' ? lanesHTML() : listHTML();
  }

  /* ───────── 详情页 ───────── */
  function stepperHTML(it) {
    const tone = it.next.tone === 'info' ? 'accent' : it.next.tone;
    const nodeIcon = n => (n.state === 'done' ? ph('check') : n.state === 'current' ? '<span class="lamp"></span>' : n.state === 'locked' ? ph('lock-simple') : '');
    return `<ol class="stepper" style="--tone:var(--${tone})" aria-label="交付路径">${pathOf(it).map(n => `<li class="step" data-state="${n.state}"><span class="node">${nodeIcon(n)}</span><b>${n.label}</b>${n.detail ? `<small>${esc(n.detail)}</small>` : ''}</li>`).join('')}</ol>`;
  }
  function detailHTML(it) {
    const tone = it.next.tone === 'info' ? 'accent' : it.next.tone;
    const pcts = Math.round((it.phase / 7) * 100);
    const cur = PATH_LABELS[it.phase];
    const clarified = it.status !== 'pending' && (it.acceptance || it.tasks);
    return `<div class="page">
      <div class="pagehead">
        <div><h1>${esc(it.title)}</h1><p>${esc(pageOf(it.project).name)} · 原始需求在 ${agoText(it.createdMin)}由 ${USERS[it.createdBy]?.name || it.createdBy} 登记</p></div>
        <div class="actions"><span class="chip mono">${esc(it.num)}</span>${badge(it, '')}</div>
      </div>
      ${stepperHTML(it)}
      <div class="stepbar"><span>第 ${it.phase + 1}/8 步 · ${cur}</span><span class="progress-track" style="flex:1"><span class="progress-fill" style="width:${pcts}%;background:var(--accent)"></span></span></div>
      <div class="nextbar" style="--tone:var(--${tone})">
        <div class="grow"><b>下一步：${esc(it.next.label)}</b><small>${esc(it.next.hint)}</small></div>
        ${actionButton(it, 'keep-label')}
      </div>
      <div class="split">
        <div class="panel">
          <div class="panel-head"><h2>原始需求</h2></div>
          <div class="panel-body">
            <blockquote class="quote">${esc(it.raw)}</blockquote>
            <dl class="kv">
              <dt>负责人</dt><dd>${ownerHTML(it.owner, false)}</dd>
              <dt>创建人</dt><dd>${esc(USERS[it.createdBy]?.name || it.createdBy)}</dd>
              <dt>登记时间</dt><dd>${agoText(it.createdMin)}</dd>
              <dt>最近运行</dt><dd>${it.run ? `<span class="mono">${esc(it.run.number)}</span> · ${esc(it.run.text || '')} ${runBadge(it.run)}` : '暂无'}</dd>
            </dl>
          </div>
        </div>
        <div class="stack">
          <div class="panel" id="clarifyPanel">
            <div class="panel-head"><h2>澄清结果</h2>${it.status !== 'pending' ? `<span class="badge" data-tone="success" data-size="sm">${ph('check')}已采纳</span>` : it.next.code === 'accept_clarification' && it.acceptance ? `<span class="badge" data-tone="accent" data-size="sm">${ph('pencil-simple')}待采纳</span>` : ''}</div>
            <div class="panel-body">
              ${it.status !== 'pending' && clarified ? `<p class="sec-title">验收标准</p><ul class="steps">${it.acceptance.map((a, i) => `<li><span class="step-check">${ph('check')}</span><span><span class="mono faint">AC${i + 1}</span> ${esc(a)}</span></li>`).join('')}</ul>
                <p class="sec-title" style="margin-top:14px">任务</p><ul class="steps">${(it.tasks || []).map((t, i) => `<li><span class="step-check">${ph('check')}</span><span><span class="mono faint">T${i + 1}</span> ${esc(t)}</span></li>`).join('')}</ul>`
                : it.next.code === 'accept_clarification' && it.acceptance ? `<p class="sec-title">逐条确认保留的验收标准与任务，再点上方「去采纳」</p>
                  ${it.acceptance.map((a, i) => `<label class="checkbox"><input type="checkbox" checked><span class="mono">AC${i + 1}</span><span>${esc(a)}</span></label>`).join('')}
                  ${(it.tasks || []).map((t, i) => `<label class="checkbox"><input type="checkbox" checked><span class="mono">T${i + 1}</span><span>${esc(t)}</span></label>`).join('')}`
                : `<p class="faint" style="margin:0;font-size:13px">${it.run?.state === 'failed' ? '澄清输出不符合 Schema，重新澄清后会在这里展示验收标准与任务。' : it.next.code === 'accept_clarification' ? 'AI 澄清已完成，等待逐条确认验收标准与任务。' : '还没有澄清结果。发起 AI 澄清后，会在这里生成用户故事、验收标准与任务。'}</p>`}
            </div>
          </div>
          <div class="panel">
            <div class="panel-head"><h2>规格包</h2>${it.spec ? `<span class="badge" data-tone="${it.spec.status === 'confirmed' ? 'success' : 'accent'}" data-size="sm">${ph(it.spec.status === 'confirmed' ? 'seal-check' : 'pencil-simple')}${SPEC_LABEL[it.spec.status]}</span>` : ''}</div>
            <div class="panel-body">
              ${it.spec ? `<dl class="kv"><dt>最新版本</dt><dd><a class="link-accent" href="#/specs/${esc(it.num)}">v${it.spec.version}</a> · ${SPEC_LABEL[it.spec.status]}</dd><dt>确认人</dt><dd>${esc(it.spec.confirmedBy || '—')}</dd></dl>` : `<p class="faint" style="margin:0;font-size:13px">还没有规格包。发起规格工作流后，分析、设计、评审三步依次通过门禁，生成草稿版本。</p>`}
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  /* ───────── 规格包详情与确认锁定 ───────── */
  function specHash(it) {
    const src = `${it.num}-v${it.spec.version}`;
    let h = 7;
    for (let i = 0; i < src.length; i++) h = ((h * 31) + src.charCodeAt(i)) >>> 0;
    return h.toString(16).padStart(8, '0') + 'c41e';
  }
  function specDetailHTML(num) {
    const it = items.find(x => x.num === num);
    if (!it || !it.spec) return `<div class="page"><div class="panel">${emptyHTML('scroll', '没有找到这个规格包', '它可能还没有生成，或属于其他项目')}<div style="text-align:center;padding-bottom:24px"><a class="btn" href="#/specs">${ph('arrow-left')}返回规格包列表</a></div></div></div>`;
    const sp = it.spec;
    const draft = sp.status === 'draft';
    const confirmed = sp.status === 'confirmed';
    const tone = confirmed ? 'success' : sp.status === 'superseded' ? 'neutral' : 'accent';
    const mayConfirm = rank(roleOf(it.project)) >= rank('maintainer');
    const hash = specHash(it);
    const acls = it.acceptance || ['验收标准由澄清结果带入，暂无明细'];
    const tasks = it.tasks || ['任务由澄清结果带入，暂无明细'];
    const action = draft
      ? `<div class="nextbar" style="--tone:var(--accent)">
          <div class="grow"><b>确认并锁定规格包 v${sp.version}</b><small>确认后内容冻结，同一需求更早的草稿版本作废，需求进入「进行中」。</small></div>
          <button class="btn btn-primary keep-label" type="button" data-confirm-spec="${esc(it.num)}"${mayConfirm ? '' : ' disabled'}>${ph('seal-check')}确认并锁定</button>
        </div>${mayConfirm ? '' : `<p class="why" style="margin:-8px 4px 14px;display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--fg-3)">${ph('lock-simple')}需要 maintainer 及以上角色才能确认（当前为 ${roleOf(it.project)}）</p>`}`
      : confirmed
        ? `<div class="nextbar" style="--tone:var(--success)"><div class="grow"><b>已由 ${esc(sp.confirmedBy || '—')} 确认并锁定</b><small>${esc(sp.confirmedAt || '')} · 内容哈希 ${hash} · 后续修改只能生成新版本</small></div><a class="btn keep-label" href="#/requirements/${esc(it.num)}">${ph('arrow-right')}查看需求</a></div>`
        : `<div class="nextbar" style="--tone:var(--neutral)"><div class="grow"><b>已作废</b><small>同一需求有更新的已确认版本。</small></div></div>`;
    return `<div class="page">
      <div class="pagehead">
        <div><h1>${esc(it.title)}</h1><p>规格包 v${sp.version} · 来源需求 <a class="link-accent" href="#/requirements/${esc(it.num)}">${esc(it.num)}</a> · 分析 → 设计 → 评审 三步生成</p></div>
        <div class="actions"><span class="badge" data-tone="${tone}">${ph(confirmed ? 'seal-check' : draft ? 'pencil-simple' : 'x')}${SPEC_LABEL[sp.status]}</span></div>
      </div>
      ${action}
      <div class="split">
        <div class="panel">
          <div class="panel-head"><h2>规格内容</h2><span class="chip mono" style="margin-left:auto">v${sp.version}</span></div>
          <div class="panel-body">
            <p class="sec-title">用户故事</p>
            <p style="margin:0 0 16px">${esc(it.raw)}</p>
            <p class="sec-title">验收标准</p>
            <ul class="steps">${acls.map((a, i) => `<li><span class="step-check">${ph('check')}</span><span><span class="mono faint">AC${i + 1}</span> ${esc(a)}</span></li>`).join('')}</ul>
            <p class="sec-title" style="margin-top:16px">任务</p>
            <ul class="steps">${tasks.map((t, i) => `<li><span class="step-check">${ph('check')}</span><span><span class="mono faint">T${i + 1}</span> ${esc(t)}</span></li>`).join('')}</ul>
            <p class="sec-title" style="margin-top:16px">评审意见</p>
            <p style="margin:0;color:var(--fg-2)">${ph('check-circle')} 评审通过 · 0 个阻断问题 · 引用依据 ${ph('book-open-text')} ${it.num === 'PAY-17' ? '3' : '2'} 条</p>
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><h2>元数据</h2></div>
          <div class="panel-body">
            <dl class="kv">
              <dt>版本</dt><dd class="mono">v${sp.version}</dd>
              <dt>状态</dt><dd>${SPEC_LABEL[sp.status]}</dd>
              <dt>内容哈希</dt><dd class="mono" title="${hash}">${hash.slice(0, 12)}…</dd>
              <dt>创建人</dt><dd>${esc(sp.createdBy || '—')}</dd>
              <dt>确认人</dt><dd>${esc(sp.confirmedBy || '—')}</dd>
              <dt>确认时间</dt><dd>${esc(sp.confirmedAt || '—')}</dd>
              <dt>工作流运行</dt><dd><span class="mono">${esc(it.run?.number || '—')}</span></dd>
              <dt>门禁</dt><dd>分析 ✓ 设计 ✓ 评审 ✓</dd>
            </dl>
          </div>
        </div>
      </div>
    </div>`;
  }
  function openConfirmSpec(it) {
    if (!it || !it.spec || it.spec.status !== 'draft') return;
    if (rank(roleOf(it.project)) < rank('maintainer')) return;
    const dlg = $('#modal');
    dlg.innerHTML = `<div class="modal-head"><div class="grow"><h2 id="modal-title">确认并锁定规格包 v${it.spec.version}？</h2><p>${esc(it.num)} · ${esc(it.title)}</p></div><button class="icon-btn" type="button" data-close-modal aria-label="关闭">${ph('x')}</button></div>
      <div class="modal-body"><p style="margin:0;color:var(--fg-2);line-height:1.65">确认后规格内容冻结为 v${it.spec.version}，同一需求更早的草稿版本作废，需求进入「进行中」，下一步是发起代码运行。此操作不可撤销。</p></div>
      <div class="modal-foot"><button class="btn" type="button" data-close-modal>取消</button><button class="btn btn-primary" type="button" data-confirm-ok="${esc(it.num)}">${ph('seal-check')}确认并锁定</button></div>`;
    if (!dlg.open) dlg.showModal();
    $('[data-confirm-ok]', dlg)?.focus();
  }
  function confirmSpec(it) {
    if (!it || !it.spec || it.spec.status !== 'draft') return;
    if (rank(roleOf(it.project)) < rank('maintainer')) return;
    const me = USERS[S.user];
    it.spec.status = 'confirmed'; it.spec.confirmedBy = me.name; it.spec.confirmedAt = '刚刚';
    it.status = 'active'; it.phase = 5; it.updatedMin = 0; it.next = N('start_code');
    if (it.run) it.run.state = 'succeeded';
    it.notes = { ...(it.notes || {}), 4: `${me.name} · 刚刚` };
    closeModal(); refreshAll();
    toast(`规格包 v${it.spec.version} 已确认并锁定`); announce();
  }

  function runFootHTML(it) {
    const run = it.run;
    if (!run) return '';
    if (run.state === 'awaiting_review') {
      const review = run.kind === 'clarify'
        ? `<a class="btn btn-primary" href="#/requirements/${esc(it.num)}">${ph('check-square-offset')}去采纳澄清</a>`
        : run.kind === 'workflow'
          ? `<a class="btn btn-primary" href="#/specs/${esc(it.num)}">${ph('seal-check')}去确认规格包</a>`
          : `<button class="btn btn-primary" type="button" data-run-act="approve" data-num="${esc(it.num)}">${ph('check')}批准</button>
             <button class="btn" type="button" data-run-act="reject" data-num="${esc(it.num)}">打回</button>`;
      return `<div class="run-foot"><span class="faint">机器已完成，等待人工决定。</span>${review}<button class="btn btn-danger" type="button" data-run-act="cancel" data-num="${esc(it.num)}">${ph('x')}取消运行</button></div>`;
    }
    if (run.state === 'handed_off') {
      const hint = run.kind === 'workflow'
        ? ((run.stop || '').includes('知识缺口') ? '规格工作流因知识缺口停下。补资料后可从失败步骤续跑，已通过的步骤不会重跑。' : '规格工作流已停下。先看步骤时间线里未通过的那一步，再决定续跑或重开。')
        : run.kind === 'code' ? '代码自动循环已停下。可以带着现有修复次数续跑，或重新发起一次代码运行。'
          : run.kind === 'clarify' ? '澄清未完成，需要人决定是否重新澄清。' : '这次运行已停下，等待人工决定。';
      const acts = run.kind === 'clarify'
        ? `<button class="btn btn-primary" type="button" data-run-act="retry" data-num="${esc(it.num)}">${ph('magic-wand')}重新澄清</button>`
        : run.kind === 'workflow'
          ? `<button class="btn btn-primary" type="button" data-run-act="resume" data-num="${esc(it.num)}">${ph('play')}从失败步骤续跑</button>
             <button class="btn" type="button" data-run-act="retry" data-num="${esc(it.num)}">${ph('arrow-clockwise')}重新发起工作流</button>
             ${(run.stop || '').includes('知识缺口') ? `<a class="btn" href="#/knowledge">${ph('books')}去知识库补资料</a>` : ''}`
          : run.kind === 'code'
            ? `<button class="btn btn-primary" type="button" data-run-act="resume" data-num="${esc(it.num)}">${ph('play')}带反馈续跑</button>
               <button class="btn" type="button" data-run-act="retry" data-num="${esc(it.num)}">${ph('arrow-clockwise')}重新发起代码运行</button>`
            : '';
      return `<div class="run-foot"><span class="faint">${hint}</span>${acts}<button class="btn btn-danger" type="button" data-run-act="cancel" data-num="${esc(it.num)}">${ph('x')}终止</button></div>`;
    }
    if (run.state === 'executing') {
      return `<div class="run-foot"><button class="btn" type="button" data-run-act="handoff" data-num="${esc(it.num)}">${ph('hand-palm')}转人工</button><button class="btn btn-danger" type="button" data-run-act="cancel" data-num="${esc(it.num)}">${ph('x')}取消运行</button></div>`;
    }
    return '';
  }
  function runDetailHTML(it) {
    const run = it.run;
    return `<div class="page"><div class="pagehead">
        <div><h1>运行 <span class="mono faint">${esc(run.number)}</span></h1><p>${esc(it.title)} · ${esc(run.text || '')}</p></div>
        <div class="actions"><a class="btn" href="#/requirements/${esc(it.num)}">${ph('arrow-left')}查看需求 ${esc(it.num)}</a></div>
      </div>
      <div class="panel"><div class="panel-head"><h2>运行详情</h2>${runBadge(run)}</div>
        <div class="panel-body">
          <dl class="kv">
            <dt>关联需求</dt><dd><a class="link-accent" href="#/requirements/${esc(it.num)}">${esc(it.num)} · ${esc(it.title)}</a></dd>
            <dt>类型</dt><dd>${esc(run.text || '—')}</dd>
            <dt>状态</dt><dd>${RUN_LABEL[run.state] || run.state}</dd>
            ${run.runner ? `<dt>Runner</dt><dd class="mono">${esc(run.runner)}</dd>` : ''}
            ${run.stop ? `<dt>停止原因</dt><dd>${esc(run.stop)}</dd>` : ''}
            <dt>负责人</dt><dd>${ownerHTML(it.owner, false)}</dd>
          </dl>
        </div>
        ${runFootHTML(it)}
      </div>
      ${changesSectionHTML(it)}</div>`;
  }
  function applyRunAct(num, act) {
    const it = items.find(x => x.num === num);
    if (!it || !it.run) return;
    const run = it.run;
    if (act === 'approve' && run.kind === 'code' && run.state === 'awaiting_review') {
      run.state = 'succeeded'; it.status = 'done'; it.stage = 'delivery'; it.phase = 7; it.next = N('none'); it.updatedMin = 0;
      toast('已批准，需求进入已交付'); announce(); render(); return;
    }
    if (act === 'reject' && run.kind === 'code' && run.state === 'awaiting_review') {
      run.state = 'handed_off'; run.stop = '评审打回且修复次数已用尽';
      it.stage = 'decision'; it.next = N('resolve_handoff'); it.updatedMin = 0;
      toast('已打回并转人工'); announce(); render(); return;
    }
    if (act === 'handoff' && run.state === 'executing') {
      run.state = 'handed_off'; run.stop = '工作台手动转人工';
      it.stage = 'decision'; it.next = N('resolve_handoff'); it.updatedMin = 0;
      toast('已转人工'); announce(); render(); return;
    }
    if (act === 'cancel' && (run.state === 'executing' || run.state === 'awaiting_review' || run.state === 'handed_off')) {
      run.state = 'cancelled'; run.stop = `${USERS[S.user].name} 取消：工作台手动取消`;
      if (it.status === 'pending') { it.stage = 'decision'; it.next = N('clarify'); }
      else if (it.status === 'clarified') { it.stage = 'decision'; it.next = N('start_workflow'); }
      else if (it.status === 'active') { it.stage = 'decision'; it.next = N('start_code'); }
      it.updatedMin = 0; toast('已取消运行'); announce(); render(); return;
    }
    if (act === 'resume' && run.state === 'handed_off') {
      run.state = 'executing'; delete run.stop;
      it.stage = 'working'; it.updatedMin = 0;
      it.next = { code: 'watch_run', label: run.kind === 'workflow' ? '规格工作流 · 续跑' : '代码运行 · 续跑', tone: 'info', hint: '从停下的位置继续', minRole: 'viewer' };
      toast('已续跑'); announce(); render();
      setTimeout(() => {
        if (!it.run || it.run.number !== run.number || it.run.state !== 'executing') return;
        if (run.kind === 'workflow') {
          const version = (it.spec?.version || 0) + 1;
          it.stage = 'review'; it.phase = 4; it.run.state = 'awaiting_review';
          it.spec = { version, status: 'draft', createdBy: USERS[it.owner]?.name || 'Codex' };
          it.next = { code: 'confirm_spec', label: `待确认规格包 v${version}`, tone: 'accent', hint: '确认后锁定，旧版本作废', minRole: 'maintainer' };
        } else {
          it.stage = 'review'; it.phase = 6; it.run.state = 'awaiting_review'; it.next = N('review_run');
        }
        it.updatedMin = 0; refreshAll(); toast(run.kind === 'workflow' ? '规格包草稿已生成' : '代码运行待评审'); announce();
      }, 1800);
      return;
    }
    if (act === 'retry' && run.state === 'handed_off') {
      simulate(it, run.kind === 'workflow' ? 'workflow' : run.kind === 'code' ? 'code' : 'clarify');
    }
  }

  /* ───────── 其他页面（保留在新外壳里） ───────── */
  function stubHTML() {
    const list = projectItems(S.project);
    if (S.path === '/roadmap') {
      const versions = [['v1.0', '框架搭建', '项目 / 需求 / 运行、最小 Harness、交付循环状态机、研发助理', 'done'], ['v2.0', '知识库与规格工作流', '知识检索与引用、规格包、顺序工作流', 'done'], ['v3.0', '需求看板', '四栏看板、交付状态机、人工接管', 'done'], ['v4.0', '代码交付循环', '统一 Runner、CliExecutor（dsh/codex）、GitProvider、CI 门禁、变更记录', 'now']];
      return `<div class="page"><div class="pagehead"><div><h1>功能地图</h1><p>版本沿一条主路径演进：需求 → 规格 → 受控代码变更</p></div></div>
        <div class="weeks">${versions.map(([v, t, m, st]) => `<div class="week${st === 'now' ? ' now' : ''}"><span class="n">${v}</span><h3>${t}</h3><p>${m}</p>${st === 'now' ? '<span class="badge" data-tone="accent" data-size="sm"><span class="lamp"></span>当前版本</span>' : '<span class="badge" data-tone="success" data-size="sm">已完成</span>'}</div>`).join('')}</div></div>`;
    }
    if (S.path.startsWith('/specs/')) return specDetailHTML(S.path.split('/')[2]);
    if (S.path.startsWith('/specs')) {
      const specs = items.filter(it => it.spec);
      return `<div class="page"><div class="pagehead"><div><h1>规格包</h1><p>${S.project} · 分析 → 设计 → 评审 生成的版本化规格；maintainer 确认后锁定</p></div></div>
        <div class="panel">${specs.length ? `<div class="list-head" style="display:grid;grid-template-columns:56px minmax(0,1fr) 100px 120px;gap:12px;padding:12px 18px;background:var(--soft);font-size:11.5px;font-weight:600;color:var(--fg-3)"><span>版本</span><span>需求</span><span>状态</span><span>确认人</span></div>${specs.map(it => `<a class="list-row" href="#/specs/${esc(it.num)}" style="grid-template-columns:56px minmax(0,1fr) 100px 120px"><span class="mono">v${it.spec.version}</span><span class="t1">${esc(it.title)} <span class="mono faint">${esc(it.num)}</span></span><span><span class="badge" data-tone="${it.spec.status === 'confirmed' ? 'success' : 'accent'}" data-size="sm">${SPEC_LABEL[it.spec.status]}</span></span><span class="t2">${esc(it.spec.confirmedBy || '—')}</span></a>`).join('')}` : emptyHTML('scroll', '这里还没有规格包', '到需求详情页发起一次规格工作流')}</div></div>`;
    }
    if (S.path.startsWith('/runs/')) {
      const no = S.path.split('/')[2];
      const owner = items.find(it => it.run && it.run.number === no);
      if (!owner) return `<div class="page"><div class="panel">${emptyHTML('pulse', `没有找到运行 ${esc(no)}`, '它可能属于其他项目，或已被移除')}<div style="text-align:center;padding-bottom:24px"><a class="btn" href="#/runs">${ph('arrow-left')}返回运行列表</a></div></div></div>`;
      return runDetailHTML(owner);
    }
    if (S.path === '/runs') return `<div class="page"><div class="pagehead"><div><h1>运行</h1><p>每一次 AI 行为都是一次运行：输入、调用、验证和停止原因都可追溯</p></div></div>
      <div class="stub"><h2>在新外壳中保留原页面</h2><p>运行列表与运行详情的结构与交互不变，只随外壳换成新的圆角卡片与侧栏；面包屑和信号条样式与看板统一。</p><ul>${list.filter(it => it.run).slice(0, 5).map(it => `<li>${ph(it.run.kind === 'workflow' ? 'scroll' : it.run.kind === 'code' ? 'code' : 'magic-wand')}<span class="mono">${it.run.number}</span><span>${esc(it.title)}</span><span class="badge" data-tone="${RUN_TONE[it.run.state] || 'neutral'}" data-size="sm">${RUN_LABEL[it.run.state] || '执行中'}</span></li>`).join('')}</ul></div></div>`;
    if (S.path === '/assistant') return `<div class="page"><div class="pagehead"><div><h1>研发助理</h1><p>聊天式入口；会话列表从侧栏卡片移到页内左列，窄屏收成顶部下拉</p></div></div><div class="stub"><h2>布局变化</h2><p>原 304px 卡片侧栏里的会话列表迁入页面左列（280px），对话区占满剩余宽度。其余对话、工具调用与运行证据不变。</p></div></div>`;
    if (S.path === '/knowledge') return `<div class="page"><div class="pagehead"><div><h1>知识库</h1><p>检索 / 文档 / 评估 三个标签保持不变；文档列表移入「文档」标签页内的左列</p></div></div><div class="stub"><h2>布局变化</h2><p>去掉图标栏右侧的二级卡片侧栏后，文档列表、类型与状态筛选放到「文档」标签页内部；引用跳转与片段高亮逻辑不变。</p></div></div>`;
    const proj = pageOf(S.project);
    return `<div class="page"><div class="pagehead"><div><h1>${esc(proj.name)} <span class="mono faint">${proj.key}</span></h1><p>成员与角色；项目切换在左侧导航的「项目」分组里完成</p></div></div><div class="stub"><h2>成员</h2><ul>${Object.values(USERS).filter(u => proj.roles[u.login]).map(u => `<li><span class="avatar sm">${u.initial}</span>${u.name}<span class="faint mono">${u.login}</span><span class="badge" data-tone="${proj.roles[u.login] === 'owner' ? 'accent' : 'neutral'}" data-size="sm" style="margin-left:auto">${proj.roles[u.login]}</span></li>`).join('') || '<li>你还没有加入任何项目</li>'}</ul></div></div>`;
  }

  function changesSectionHTML(it) {
    const run = it.run;
    if (!run || run.kind !== 'code') return '';
    const ci = it.ci;
    const ciHtml = ci
      ? `<div class="changes-ci"><span class="badge badge-ci" data-tone="${CI_TONE[ci] || 'neutral'}">${ci === 'pending' ? '<span class="lamp"></span>' : ph(ci === 'pass' ? 'check-circle' : 'warning-circle')}${CI_LABEL[ci] || ci}</span>${ci === 'pending' ? '<span class="faint" style="font-size:12.5px">Gitea Actions 正在检查，完成后自动回调</span>' : ci === 'fail' ? '<span class="faint" style="font-size:12.5px">编译、ruff 或 pytest 有步骤失败，将进入修复循环</span>' : '<span class="faint" style="font-size:12.5px">所有检查通过，可进行人工评审</span>'}</div>`
      : '';
    if (!run.changes) {
      return `<div class="panel" id="changesPanel">
        <div class="panel-head"><h2>变更</h2>${run.state !== 'executing' && ci ? ciHtml.replace('<div class="changes-ci">', '').replace('</div>', '') : ''}</div>
        <div class="panel-body">${ciHtml}<p class="faint" style="margin:0;font-size:13px">本次运行还没有提交。Runner 完成并通过关卡后，分支、commit hash 和影响文件将在这里展示。</p></div>
      </div>`;
    }
    const ch = run.changes;
    const files = ch.files || [];
    const reverted = ch.reverted || [];
    const fileItems = files.map(f => {
      const isReverted = reverted.includes(f);
      return `<div class="change-file${isReverted ? ' reverted' : ''}">
        <span class="change-file-name">${esc(f)}${isReverted ? `<span class="badge" data-tone="warn" data-size="sm" style="margin-left:6px">${ph('arrow-counter-clockwise')}已回滚</span>` : ''}</span>
        ${!isReverted && ch.patch ? `<details class="diff-block"><summary>查看 diff</summary><pre class="code diff-code">${esc(ch.patch)}</pre></details>` : ''}
      </div>`;
    }).join('');
    const rollbackCmd = `git revert ${ch.commit || 'fake-abc123def456'}`;
    return `<div class="panel" id="changesPanel">
      <div class="panel-head"><h2>变更</h2></div>
      <div class="panel-body">
        ${ciHtml}
        <dl class="kv" style="margin-bottom:12px">
          <dt>分支</dt><dd class="mono">${esc(ch.branch || 'ai/run-' + (run.number || ''))}</dd>
          <dt>Commit</dt><dd class="mono">${esc(ch.commit || 'fake-abc123def456')}</dd>
          ${ch.pr_url ? `<dt>PR</dt><dd><a class="link-accent" href="${esc(ch.pr_url)}" target="_blank">${esc(ch.pr_url)}</a></dd>` : ''}
        </dl>
        <p class="sec-title">影响文件（${files.length} 个）</p>
        <div class="change-files">${fileItems || '<p class="faint" style="margin:0;font-size:13px">没有检测到改动</p>'}</div>
        <div class="rollback-card">
          <span>${ph('arrow-counter-clockwise')}<b>回滚点</b><small>平台不执行 revert，只展示命令</small></span>
          <code class="mono" style="font-size:12px;color:var(--warn)">${esc(rollbackCmd)}</code>
          <button class="btn" type="button" onclick="navigator.clipboard.writeText('${esc(rollbackCmd)}').then(()=>{})">${ph('copy')}复制命令</button>
        </div>
      </div>
    </div>`;
  }
  function sheetHTML(it) {
    const a = actionFor(it);
    const locked = !actionable(it);
    const tone = it.next.tone === 'info' ? 'accent' : it.next.tone;
    const pathHTML = pathOf(it).map(n => `<li data-state="${n.state}"><span class="node">${n.state === 'done' ? ph('check') : n.state === 'current' ? '<span class="lamp" style="color:var(--accent)"></span>' : n.state === 'locked' ? ph('lock-simple') : ''}</span><div><b>${n.label}</b>${n.detail ? `<small>${esc(n.detail)}</small>` : ''}</div></li>`).join('');
    return `<div class="sheet-inner">
      <div class="sheet-head">
        <div class="grow">
          <div class="sheet-kicker"><span class="mono faint">${esc(it.num)}</span><span class="chip">${esc(it.project)}</span>${badge(it)}</div>
          <h2 class="sheet-title" id="sheet-title">${esc(it.title)}</h2>
        </div>
        <button class="icon-btn" type="button" data-close-sheet aria-label="关闭">${ph('x')}</button>
      </div>
      <div class="sheet-body">
        <blockquote class="quote">${esc(it.raw)}</blockquote>
        <div class="next-card" style="--tone:var(--${tone})">${ph(TONE_ICON[it.next.tone] || 'info')}<div><b>${esc(it.next.label)}</b><small>${esc(it.next.hint)}</small></div></div>
        <dl class="kv">
          <dt>负责人</dt><dd>${ownerHTML(it.owner, false)}</dd>
          <dt>当前栏位</dt><dd>${STAGES[it.stage].label}</dd>
          <dt>下一步</dt><dd>${esc(it.next.label)}</dd>
          ${it.spec ? `<dt>规格包</dt><dd>v${it.spec.version} · ${SPEC_LABEL[it.spec.status]}${it.spec.confirmedBy ? ' · 确认人 ' + esc(it.spec.confirmedBy) : ''} · 共 ${it.spec.version} 个版本</dd>` : ''}
          ${it.run ? `<dt>最近运行</dt><dd><span class="mono">${esc(it.run.number)}</span> · ${esc(it.run.text || '')} ${runBadge(it.run)}</dd>` : ''}
        </dl>
        <h3 class="sec-title" style="margin-top:20px">交付路径</h3>
        <ol class="path">${pathHTML}</ol>
      </div>
      <div class="sheet-foot">
        ${actionButton(it)}
        ${locked && it.next.minRole !== 'viewer' ? `<p class="why" id="why-${esc(it.num)}">${ph('lock-simple')}需要 ${esc(it.next.minRole)} 及以上角色</p>` : ''}
        <a class="sheet-link" href="#/requirements/${esc(it.num)}" data-close-sheet>打开完整详情 ${ph('arrow-right')}</a>
      </div>
    </div>`;
  }
  function openSheet(num) {
    const it = items.find(x => x.num === num);
    if (!it) return;
    S.openNum = num;
    const dlg = $('#sheet');
    dlg.innerHTML = sheetHTML(it);
    if (!dlg.open) dlg.showModal();
  }
  function closeSheet() {
    const dlg = $('#sheet');
    if (dlg.open) dlg.close();
    S.openNum = null;
  }

  /* ───────── 创建代码任务弹窗（v4） ───────── */
  function openCodeTaskModal(it) {
    const mayStart = rank(roleOf(it.project)) >= rank('developer');
    const specReady = it.spec && it.spec.status === 'confirmed';
    const dlg = $('#modal');
    dlg.innerHTML = `<form id="codeTaskForm" novalidate>
      <div class="modal-head"><div class="grow"><h2 id="modal-title">创建代码任务</h2><p>${esc(it.num)} · ${esc(it.title)}</p></div><button class="icon-btn" type="button" data-close-modal aria-label="关闭">${ph('x')}</button></div>
      <div class="modal-body">
        <p class="sec-title">选择 Runner</p>
        <p class="faint" style="margin:0 0 12px;font-size:12.5px">GitProvider 跟随配置（fake / gitea），此处只选执行器。</p>
        <div class="runner-list">${RUNNER_OPTIONS.map((r, i) => `<label class="runner-opt"><input type="radio" name="runner" value="${r.value}"${i === 0 ? ' checked' : ''}><div><b>${r.label}</b><small>${r.desc}</small></div></label>`).join('')}</div>
        ${specReady ? `<p class="faint" style="margin:12px 0 0;font-size:12.5px">${ph('seal-check')} 基于已确认规格包 v${it.spec.version}，影响面分析将在创建时执行，越界改动自动回滚。</p>` : `<p class="form-error" role="alert">需要已确认的规格包才能创建代码任务</p>`}
      </div>
      <div class="modal-foot"><span class="note">${specReady ? '创建后自动进入执行 → 验证 → CI 门禁循环' : '先确认规格包'}</span><button class="btn" type="button" data-close-modal>取消</button><button class="btn btn-primary" type="submit"${mayStart && specReady ? '' : ' disabled'}>${ph('code')}创建并运行</button></div>
    </form>`;
    if (!dlg.open) dlg.showModal();
  }
  function submitCodeTask() {
    const it = items.find(x => x.num === (S.pendingCodeNum || ''));
    closeModal();
    if (!it) return;
    const sel = document.querySelector('input[name=runner]:checked');
    S.pendingRunner = sel ? sel.value : 'harness';
    simulate(it, 'code');
    S.pendingCodeNum = '';
  }

  /* ───────── 新建需求弹窗 ───────── */
  function openNew() {
    if (!can('developer')) return;
    const dlg = $('#modal');
    dlg.innerHTML = `<form id="newForm" novalidate>
      <div class="modal-head"><div class="grow"><h2 id="modal-title">新建需求</h2><p>先记录问题和目标，后续再澄清、确认规格与授权</p></div><button class="icon-btn" type="button" data-close-modal aria-label="关闭">${ph('x')}</button></div>
      <div class="modal-body">
        <label class="field">事项标题 <span class="chip" style="margin-left:4px">${pageOf(S.project).key}</span><input class="input" id="fTitle" name="title" required maxlength="80" placeholder="例如：订单取消后释放预占" autocomplete="off"></label>
        <label class="field">问题与目标<textarea class="input" id="fRaw" name="raw" required maxlength="600" placeholder="说明现场问题和希望达到的结果"></textarea></label>
        <p class="form-error" id="fErr" role="alert" hidden></p>
      </div>
      <div class="modal-foot"><span class="note">登记后在卡片上发起 AI 澄清</span><button class="btn" type="button" data-close-modal>取消</button><button class="btn btn-primary" type="submit">${ph('plus')}登记需求</button></div>
    </form>`;
    if (!dlg.open) dlg.showModal();
    $('#fTitle').focus();
  }
  function closeModal() { const d = $('#modal'); if (d.open) d.close(); }
  function createItem() {
    const title = $('#fTitle').value.trim();
    const raw = $('#fRaw').value.trim();
    const err = $('#fErr');
    if (!title || !raw) {
      err.hidden = false;
      err.textContent = !title ? '请填写事项标题' : '请填写问题与目标';
      (!title ? $('#fTitle') : $('#fRaw')).focus();
      return;
    }
    const maxNo = Math.max(0, ...projectItems(S.project).map(it => parseInt(it.num.split('-')[1], 10) || 0));
    const num = `${S.project}-${String(maxNo + 1).padStart(2, '0')}`;
    const me = USERS[S.user];
    items.unshift({ num, project: S.project, title, raw, status: 'pending', owner: me.login, createdBy: me.login, createdMin: 0, updatedMin: 0, stage: 'decision', phase: 1, next: N('clarify'), notes: { 0: `${me.name} · 刚刚` } });
    closeModal();
    S.q = ''; S.mine = false; S.assignee = 'all'; S.stage = 'all'; S.view = 'board'; S.mobileStage = 'decision';
    syncHash(); render();
    toast(`已登记 ${num}`);
    openSheet(num);
    announce();
  }

  /* ───────── Toast 与读屏播报 ───────── */
  function toast(msg) {
    const host = $('#toasts');
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `${ph('check-circle')}${esc(msg)}`;
    host.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }, 2600);
  }
  function announce() {
    const sm = summarize(projectItems(S.project));
    $('#live').textContent = `待你决定 ${sm.actionable} 条，处理中 ${sm.working} 条，待评审 ${sm.review} 条`;
  }

  /* ───────── 路由与渲染 ───────── */
  function route() {
    const raw = location.hash.replace(/^#/, '') || '/requirements';
    const [path, qs] = raw.split('?');
    return { path: path || '/requirements', params: new URLSearchParams(qs || '') };
  }
  function readBoardParams(p) {
    S.q = p.get('q') || '';
    S.mine = p.get('mine') === '1';
    S.assignee = p.get('assignee') || 'all';
    S.stage = p.get('stage') || 'all';
    const v = p.get('view');
    if (v === 'list' || v === 'board') { S.view = v; localStorage.setItem('scp.view', v); }
  }
  function syncHash() {
    if (S.path !== '/requirements') return;
    const p = new URLSearchParams();
    if (S.q) p.set('q', S.q);
    if (S.mine) p.set('mine', '1');
    if (S.assignee !== 'all') p.set('assignee', S.assignee);
    if (S.stage !== 'all') p.set('stage', S.stage);
    if (S.view === 'list') p.set('view', 'list');
    const qs = p.toString();
    history.replaceState(null, '', `#/requirements${qs ? '?' + qs : ''}`);
  }
  function applyProject(key) {
    if (!PROJECTS.some(p => p.key === key)) return false;
    S.project = key;
    localStorage.setItem('scp.project', key);
    return true;
  }
  function syncRoute() {
    const r = route();
    S.path = r.path;
    S.animate = true;
    if (r.path === '/requirements') readBoardParams(r.params);
    if (r.path.startsWith('/projects/')) applyProject(r.path.split('/')[2]);
  }

  function render() {
    document.body.classList.toggle('is-collapsed', S.collapsed);
    $('#app').classList.toggle('collapsed', S.collapsed);
    $('#nav').innerHTML = navHTML();
    $('#topbar').innerHTML = topbarHTML();
    $('#tabbar').innerHTML = tabbarHTML();
    const main = $('#main');
    if (S.path === '/requirements') main.innerHTML = boardMainHTML();
    else if (S.path.startsWith('/requirements/')) {
      const num = S.path.split('/')[2];
      const it = items.find(x => x.num === num);
      const projIt = it ? it.project : null;
      if (it && projIt !== S.project) applyProject(projIt);
      main.innerHTML = it ? (roleOf(it.project) ? detailHTML(it) : `<div class="page"><div class="panel">${emptyHTML('lock-key', `你不是 ${it.project} 的成员`, '无权查看这条需求')}</div></div>`) : `<div class="page"><div class="panel">${emptyHTML('tray', '没有找到这条需求', '它可能属于其他项目，或已被移除')}</div></div>`;
    } else main.innerHTML = stubHTML();
    /* 入场动效只在路由切换时播一次，筛选、刷新等原地更新不整页重播 */
    const pg = main.querySelector('.page');
    if (pg && S.animate) pg.classList.add('page--enter');
    S.animate = false;
  }
  function refreshAll() {
    render();
    if (S.openNum) {
      const it = items.find(x => x.num === S.openNum);
      if (it) { const d = $('#sheet'); const inner = sheetHTML(it); if (d.open) d.innerHTML = inner; }
    }
  }

  /* ───────── 事件（统一委托） ───────── */
  document.addEventListener('click', e => {
    const t = e.target.closest('button,a,[data-close-sheet]');
    if (!t) {
      if (!e.target.closest('.select')) closeSelect();
      if (!e.target.closest('.menu-anchor')) closeMenu();
      return;
    }
    if (t.matches('[data-open]')) { openSheet(t.dataset.open); return; }
    if (t.matches('[data-close-sheet]')) { closeSheet(); return; }
    if (t.matches('[data-close-modal]')) { closeModal(); return; }
    if (t.matches('[data-confirm-spec]')) { openConfirmSpec(items.find(x => x.num === t.dataset.confirmSpec)); return; }
    if (t.matches('[data-confirm-ok]')) { confirmSpec(items.find(x => x.num === t.dataset.confirmOk)); return; }
    if (t.matches('[data-new]')) { if (!t.disabled) openNew(); return; }
    if (t.matches('[data-collapse]')) { S.collapsed = !S.collapsed; localStorage.setItem('scp.collapsed', S.collapsed ? '1' : '0'); render(); return; }
    if (t.matches('[data-theme-toggle]')) { setTheme(theme() === 'dark' ? 'light' : 'dark'); return; }
    if (t.matches('[data-user]')) { S.user = t.dataset.user; localStorage.setItem('scp.user', S.user); closeMenu(); closeSheet(); render(); announce(); return; }
    if (t.matches('[data-id-toggle]')) { toggleMenu(); return; }
    if (t.matches('[data-id-toggle-mobile]')) {
      const cur = Object.values(USERS); const i = cur.findIndex(u => u.login === S.user);
      const next = cur[(i + 1) % cur.length];
      S.user = next.login; localStorage.setItem('scp.user', S.user); render();
      toast(`已切换为 ${next.name} · ${roleOf(S.project) || '非成员'}`); announce(); return;
    }
    if (t.matches('[data-select-toggle]')) { toggleSelect(); return; }
    if (t.matches('[data-assignee]')) { S.assignee = t.dataset.assignee; closeSelect(); syncHash(); render(); return; }
    if (t.matches('[data-mine-toggle]')) { S.mine = !S.mine; syncHash(); render(); return; }
    if (t.matches('[data-view]')) { S.view = t.dataset.view; localStorage.setItem('scp.view', S.view); syncHash(); render(); return; }
    if (t.matches('[data-mstage]')) { S.mobileStage = t.dataset.mstage; $('#main').innerHTML = boardMainHTML(); return; }
    if (t.matches('[data-clear]')) { S.q = ''; S.mine = false; S.assignee = 'all'; syncHash(); render(); return; }
    if (t.matches('[data-sig]')) {
      const k = t.dataset.sig;
      if (k === 'mine' || k === 'mine-link') S.mine = !S.mine;
      else if (k === 'working') S.stage = S.stage === 'working' ? 'all' : 'working';
      else if (k === 'review') S.stage = S.stage === 'review' ? 'all' : 'review';
      else if (k === 'error') S.stage = 'decision';
      syncHash(); render(); return;
    }
    if (t.matches('[data-lane]')) { S.stage = S.stage === t.dataset.lane ? 'all' : t.dataset.lane; $('#main').innerHTML = boardMainHTML(); syncHash(); return; }
    if (t.matches('[data-action]')) { doAction(t); return; }
    if (t.matches('[data-run-act]')) { applyRunAct(t.dataset.num, t.dataset.runAct); return; }
    if (t.matches('[data-refresh]')) { t.firstElementChild.style.animation = 'spin 700ms linear'; toast('已刷新'); setTimeout(() => render(), 500); return; }
    if (t.matches('[data-project]')) {
      e.preventDefault();
      applyProject(t.dataset.project);
      if (S.path !== '/requirements') location.hash = '#/requirements'; else render();
      return;
    }
  });
  document.addEventListener('input', e => {
    if (!e.target.matches('[data-search]')) return;
    S.q = e.target.value;
    syncHash();
    /* 只换看板区，保留搜索框焦点与光标位置；计数同步更新 */
    const area = $('#boardArea');
    if (area) area.innerHTML = S.view === 'board' ? lanesHTML() : listHTML();
    const list = filteredItems();
    const total = projectItems(S.project).length;
    const count = $('#boardCount');
    if (count) count.textContent = hasFilter() ? `${list.length} / ${total} 条 · ${S.project} · 已筛选` : `${total} 条 · ${S.project}`;
    const slot = $('#filterSlot');
    if (slot) slot.innerHTML = hasFilter() ? `<span class="filter-tag">已筛选<button type="button" data-clear aria-label="清除筛选">${ph('x')}</button></span>` : '';
  });
  document.addEventListener('submit', e => {
    if (e.target.id === 'newForm') { e.preventDefault(); createItem(); }
    if (e.target.id === 'codeTaskForm') { e.preventDefault(); submitCodeTask(); }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if ($('#assigneeSelect .select-list') && !$('#assigneeSelect .select-list').hidden) { closeSelect(); $('#assigneeSelect .select-btn').focus(); }
    else if ($('#idMenu') && !$('#idMenu').hidden) { closeMenu(); }
  });
  function toggleMenu() {
    const m = $('#idMenu'); const b = $('[data-id-toggle]');
    if (!m) return;
    m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden));
    if (!m.hidden) closeSelect();
  }
  function closeMenu() {
    const m = $('#idMenu'); const b = $('[data-id-toggle]');
    if (m && !m.hidden) { m.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); }
  }
  function toggleSelect() {
    const l = $('#assigneeSelect .select-list'); const b = $('[data-select-toggle]');
    if (!l) return;
    l.hidden = !l.hidden; b.setAttribute('aria-expanded', String(!l.hidden));
    if (!l.hidden) { closeMenu(); const cur = $('[aria-selected=true]', l) || $('.select-opt', l); cur && cur.focus(); }
  }
  function closeSelect() {
    const l = $('#assigneeSelect .select-list'); const b = $('[data-select-toggle]');
    if (l && !l.hidden) { l.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); }
  }
  $('#sheet').addEventListener('close', () => { S.openNum = null; });
  $('#modal').addEventListener('click', e => { if (e.target === $('#modal')) closeModal(); });
  $('#sheet').addEventListener('click', e => { if (e.target === $('#sheet')) closeSheet(); });
  window.addEventListener('hashchange', () => { closeSheet(); syncRoute(); render(); const m = $('#main'); if (m) m.scrollTop = 0; window.scrollTo(0, 0); });

  /* ───────── 启动 ───────── */
  if (!localStorage.getItem('scp.theme') && matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.dataset.theme = 'dark';
  if (!PROJECTS.some(p => p.key === S.project)) applyProject('PAY');
  if (!USERS[S.user]) S.user = 'daniel';
  if (!location.hash) location.hash = '#/requirements';
  syncRoute();
  render();
  announce();
})();
