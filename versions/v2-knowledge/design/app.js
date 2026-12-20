/* ShipCycle v1 + v2 prototype: static mock, no backend */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ic = (n, cls = '') => `<i class="ph ph-${n} ${cls}" aria-hidden="true"></i>`;

/* ===== SECTION: mock data ===== */
const USERS = {
  henry: { id: 'usr_henry', name: 'Henry', initial: 'H', role: 'owner', label: 'PAY · owner' },
  daniel: { id: 'usr_daniel', name: 'Daniel', initial: 'D', role: 'developer', label: 'PAY · developer' },
  oliver: { id: 'usr_oliver', name: 'Oliver', initial: 'O', role: 'maintainer', label: 'PAY · maintainer' },
  guest: { id: 'usr_guest', name: 'Guest', initial: 'G', role: null, label: '非成员' },
};
const state = {
  user: localStorage.getItem('sc.user') || 'daniel',
  project: 'PAY',
  theme: localStorage.getItem('sc.theme') || 'light',
};
const DATA = {
  projects: [
    { key: 'PAY', name: '支付中心', desc: '收单、退款、对账', owner: 'Henry', reqs: 12, runs: 9,
      members: [{ name: 'Henry', role: 'owner' }, { name: 'Oliver', role: 'maintainer' }, { name: 'Daniel', role: 'developer' }] },
    { key: 'MALL', name: '商城前台', desc: '商品、购物车、下单', owner: 'Henry', reqs: 7, runs: 4, members: [{ name: 'Henry', role: 'owner' }] },
    { key: 'LOG', name: '物流履约', desc: '仓配、运单、签收', owner: 'Henry', reqs: 3, runs: 1, members: [{ name: 'Henry', role: 'owner' }] },
  ],
  requirements: [
    { id: 'PAY-12', title: '退款接口增加金额上限校验', status: 'pending', assignee: 'Daniel', creator: 'Henry', ago: '2 小时前',
      raw: '退款不能超过原订单金额', runs: ['PAY-R-12', 'PAY-R-9', 'PAY-R-7'],
      clar: { run: 'PAY-R-9',
        story: '作为客服，我希望发起退款时系统自动校验金额不超过原订单实付，以免超额退款造成资损。',
        ac: ['退款金额 ≤ 原订单实付金额减去已退款金额', '超限时返回 422，错误码 REFUND_AMOUNT_EXCEEDED', '部分退款可多次发起，累计不超过实付'],
        tasks: ['新增 validate_refund_amount 校验函数', '补充超限与累计退款的单元测试', '更新退款接口错误码文档'] } },
    { id: 'PAY-11', title: '支付回调幂等处理', status: 'active', assignee: 'Henry', creator: 'Henry', ago: '1 天前', raw: '同一笔回调重复到达时不能重复入账', runs: ['PAY-R-6'] },
    { id: 'PAY-10', title: '对账文件支持按商户拆分', status: 'clarified', assignee: 'Oliver', creator: 'Henry', ago: '2 天前', raw: '对账文件太大，按商户拆开', runs: ['PAY-R-10', 'PAY-R-5'] },
    { id: 'PAY-9', title: '退款单号改为雪花算法', status: 'done', assignee: 'Daniel', creator: 'Oliver', ago: '5 天前', raw: '退款单号偶发重复', runs: [] },
  ],
  runs: [
    { id: 'PAY-R-12', title: '规格工作流：退款接口增加金额上限校验', kind: 'workflow', req: 'PAY-12', state: 'awaiting_review', resp: 'Daniel', initiator: 'Daniel',
      runner: 'DeepSeek', spec: 'spec_1', dur: '18.4s', tokens: '1.9k', trace: '7c1e9a4b2d8f6035a1c7e9b4d2f6081a' },
    { id: 'PAY-R-10', title: '规格工作流：对账文件支持按商户拆分', kind: 'workflow', req: 'PAY-10', state: 'succeeded', resp: 'Oliver', initiator: 'Oliver',
      runner: 'DeepSeek', spec: 'spec_3', dur: '16.2s', tokens: '1.6k', trace: '3b8d5f2a9c1e7406b2d8f5a3c9e17406' },
    { id: 'PAY-R-7', title: '给退款接口补金额上限校验', kind: 'code', req: 'PAY-12', state: 'verifying', resp: 'Daniel', initiator: 'Daniel',
      runner: 'DeepSeek', repairs: [1, 2], dur: '3m12s', tokens: '3.4k', trace: '4f2a8c0e1b7d4e6a9f3c2d5b8a1e9c1e',
      chain: [['ready', 'done'], ['executing', 'done'], ['verifying', 'fail', 'pytest 1 失败'], ['feedback', 'done'], ['repairing', 'done'], ['executing', 'done'], ['verifying', 'current', '正在执行 ruff']],
      cycles: [
        { seq: 1, stop: '无工具调用', rounds: 4,
          loop: [{ t: 'model', d: '规划修改点', tok: '1.1k', ms: 820 }, { t: 'tool', name: 'read_file', arg: 'orders/refund.py', ok: true, ms: 12 },
            { t: 'tool', name: 'apply_patch', arg: '+12 −2', ok: true, ms: 30 }, { t: 'model', d: '无工具调用 → 结束', tok: '0.6k', ms: 540 }],
          verify: [['结构', 'pass'], ['ruff', 'pass'], ['pytest', 'fail', 'test_refund_cap_partial']],
          decision: 'repair', reason: '测试失败，已修复 0 次 < 上限 2' },
        { seq: 2, stop: '无工具调用', rounds: 3,
          loop: [{ t: 'model', d: '读取失败用例与报错', tok: '1.3k', ms: 910 }, { t: 'tool', name: 'apply_patch', arg: '+4 −1', ok: true, ms: 28 },
            { t: 'model', d: '无工具调用 → 结束', tok: null, ms: 470 }],
          verify: [['结构', 'pass'], ['ruff', 'run'], ['pytest', 'wait']],
          decision: null, reason: '验证进行中' },
      ] },
    { id: 'PAY-R-9', title: '澄清：退款接口增加金额上限校验', kind: 'clarify', req: 'PAY-12', state: 'succeeded', resp: 'Daniel', initiator: 'Daniel', runner: 'DeepSeek', dur: '2.3s', tokens: '1.2k' },
    { id: 'PAY-R-6', title: '支付回调幂等处理', kind: 'code', req: 'PAY-11', state: 'handed_off', resp: 'Henry', initiator: 'Henry', runner: 'DeepSeek', dur: '6m40s', tokens: '8.9k', stopReason: '修复次数达到上限 2' },
    { id: 'PAY-R-5', title: '对账文件按商户拆分', kind: 'code', req: 'PAY-10', state: 'awaiting_review', resp: 'Oliver', initiator: 'Oliver', runner: 'Codex', dur: '4m05s', tokens: null },
    { id: 'PAY-R-4', title: '研发助理对话', kind: 'chat', req: null, state: 'cancelled', resp: 'Daniel', initiator: 'Daniel', runner: 'DeepSeek', dur: '12s', tokens: '0.3k' },
  ],
  sessions: [
    { id: 's1', title: '退款金额上限需求', status: 'done', ago: '2 小时前',
      queue: ['把验收标准补一条超时场景'],
      msgs: [
        { role: 'user', text: '退款不能超过原订单金额，帮我登记成 PAY 的需求并澄清一下' },
        { role: 'assistant',
          tools: [{ name: 'create_requirement', arg: 'project=PAY, title=退款接口增加金额上限校验', ok: true, ms: 46 }, { name: 'clarify_requirement', arg: 'id=PAY-12', ok: true, ms: 2310 }],
          text: '已登记 PAY-12，并生成澄清草稿：1 条用户故事、3 条验收标准、3 个任务。请到需求详情逐条确认后采纳。',
          run: { id: 'PAY-R-9', kind: '澄清', verify: '结构校验通过', tok: '1.2k' } },
      ] },
    { id: 's2', title: '回调幂等的边界条件', status: 'running', ago: '刚刚', msgs: [] },
    { id: 's3', title: '对账脚本报错排查', status: 'failed', ago: '昨天', msgs: [] },
    { id: 's4', title: '退款单号重复问题', status: 'unread', ago: '3 天前', msgs: [] },
  ],
  roadmap: [
    ['v1.0', '框架搭建', '项目 / 需求 / 运行、最小 Harness、交付循环状态机、研发助理', 'done'],
    ['v2.0', '知识库与规格工作流', '知识检索与引用、规格包、顺序工作流', 'now'],
  ],
};

/* ===== SECTION: ui helpers ===== */
const RUN_TONE = {
  ready: ['neutral', 'clock', '就绪'], executing: ['info', 'lamp', '执行中'], verifying: ['info', 'lamp', '验证中'],
  feedback: ['warn', 'arrows-clockwise', '反馈'], repairing: ['warn', 'arrows-clockwise', '修复中'],
  awaiting_review: ['accent', 'seal-check', '待评审'], handed_off: ['warn', 'hand-palm', '已转人工'],
  succeeded: ['success', 'check', '已完成'], failed: ['error', 'warning-circle', '失败'], cancelled: ['neutral', 'x', '已取消'],
};
const REQ_TONE = {
  pending: ['warn', 'question', '待澄清'], clarified: ['accent', 'list-checks', '已澄清'],
  active: ['info', 'lamp', '进行中'], done: ['success', 'check', '已完成'],
};
const KIND = { code: ['code', '代码任务'], clarify: ['magic-wand', '澄清'], chat: ['chat-circle-dots', '对话'], workflow: ['scroll', '规格工作流'] };
function badge([tone, glyph, label]) {
  const g = glyph === 'lamp' ? '<span class="lamp" aria-hidden="true"></span>' : ic(glyph);
  return `<span class="badge" data-tone="${tone}">${g}${label}</span>`;
}
const runBadge = s => badge(RUN_TONE[s]);
const reqBadge = s => badge(REQ_TONE[s]);
const findReq = id => DATA.requirements.find(r => r.id === id);
const findRun = id => DATA.runs.find(r => r.id === id);
const tok = v => v == null ? '<span class="faint">未知</span>' : `<span class="mono">${v}</span>`;
function forbidden() {
  const rid = 'req_' + Math.random().toString(16).slice(2, 10);
  return `<div class="page"><div class="panel lock"><div class="empty">
    <div class="big">${ic('lock-key')}</div>
    <h2>你不是 ${state.project} 的成员</h2>
    <p>当前身份：${USERS[state.user].name}。项目内的需求和运行记录只对成员可见，请联系 owner Henry加入项目。</p>
    <p class="mono faint">HTTP 403 · ${rid}</p>
  </div></div></div>`;
}
const guard = fn => (...a) => isMember() ? fn(...a) : forbidden();
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 3000);
}
const isMember = () => USERS[state.user].role !== null;

/* ===== SECTION: pages ===== */
const placeholder = name => `<div class="page"><h1>${name}</h1><p class="muted">页面待填充</p></div>`;
/* assistant */
const SESS_MARK = {
  done: '',
  running: '<span class="lamp ml-auto" style="color:var(--info)" aria-label="回复中"></span>',
  failed: '<i class="ph ph-warning-circle ml-auto" style="color:var(--error)" aria-label="回复失败"></i>',
  unread: '<span class="dot" aria-label="有未读回复"></span>',
};
function assistantSide(id) {
  const cur = id || 's1';
  return `<div class="side-head"><h2>会话</h2><button class="btn btn-sm btn-soft ml-auto" type="button" data-act="todo">${ic('plus')}新会话</button></div>
  <div class="search" style="margin:0 14px 8px">${ic('magnifying-glass')}<input class="input" style="width:100%" placeholder="搜索会话" aria-label="搜索会话"></div>
  ${DATA.sessions.map(s => `<a class="side-item ${s.id === cur ? 'on' : ''}" href="#/assistant/${s.id}">${ic('chat-circle')}<span>${esc(s.title)}</span>${SESS_MARK[s.status]}</a>`).join('')}`;
}
function aiMsg(m) {
  const tools = (m.tools || []).map(t => `<details class="toolblock"><summary>${ic('wrench')}<span class="mono">${t.name}</span>
    <span class="badge" data-tone="success">${ic('shield-check')}白名单</span><span class="faint ml-auto mono">${t.ms}ms</span></summary>
    <div class="body mono">${esc(t.arg)}</div></details>`).join('');
  const r = m.run ? `<div class="runcard" role="button" tabindex="0" data-run="${m.run.id}">${ic('pulse')}<span class="mono">${m.run.id}</span>
    <span>· ${m.run.kind}</span>${badge(['success', 'check', m.run.verify])}<span class="mono faint">${m.run.tok} tokens</span>${ic('caret-right', 'faint')}</div>` : '';
  return `<div class="msg-ai">${tools}<div>${esc(m.text)}</div>${r}</div>`;
}
function assistantMain(id) {
  const s = DATA.sessions.find(x => x.id === (id || 's1')) || DATA.sessions[0];
  const empty = !s.msgs.length;
  const body = empty
    ? `<div class="chat-hero"><div class="mark">${ic('arrows-clockwise')}</div><h1>研发助理</h1><p class="muted">把一句话需求交给我，我来登记、澄清并发起运行</p></div>`
    : s.msgs.map(m => m.role === 'user' ? `<div class="msg-user">${esc(m.text)}</div>` : aiMsg(m)).join('');
  const queue = s.queue ? `<div class="queue">${s.queue.map(q => `<div class="queue-row">${ic('stack', 'faint')}<span class="txt">${esc(q)}</span>
    <button class="btn btn-sm btn-ghost" type="button" data-act="todo">引导</button><button class="btn btn-sm btn-ghost" type="button" data-act="todo">编辑</button>
    <button class="btn btn-sm btn-ghost btn-icon" type="button" aria-label="删除排队消息" data-act="todo">${ic('x')}</button></div>`).join('')}</div>` : '';
  const starters = empty ? `<div class="starters"><button class="btn" type="button" data-act="todo">${ic('plus-circle')}登记新需求</button>
    <button class="btn" type="button" data-act="todo">${ic('magic-wand')}澄清已有需求</button></div>` : '';
  return `<div class="chat"><div class="msgs">${body}</div><div class="composer-wrap">${queue}
    <div class="composer"><textarea aria-label="输入消息" placeholder="描述需求，输入 @ 引用项目、需求或运行"></textarea>
    <div class="composer-bar"><button class="btn btn-ghost btn-icon" type="button" aria-label="添加附件或引用">${ic('plus')}</button>
    <span class="chip mono">${ic('folders')} ${state.project}</span><span class="chip">${ic('cpu')} DeepSeek</span>
    <button class="btn btn-primary ml-auto" type="button" data-act="todo">${ic('paper-plane-right')}发送</button></div></div>${starters}</div></div>`;
}

/* projects */
const ROLE_LABEL = { owner: 'Owner', maintainer: 'Maintainer', developer: 'Developer', viewer: 'Viewer' };
function projectsMain(key) {
  if (key) return projectDetail(key);
  return `<div class="page"><div class="page-head"><div><h1>项目</h1><p>北辰云商 · ${DATA.projects.length} 个项目</p></div>
    <div class="actions"><button class="btn btn-primary" type="button" data-act="todo">${ic('plus')}新建项目</button></div></div>
    <div class="grid">${DATA.projects.map(p => `<a class="panel pcard" href="#/projects/${p.key}"><div class="pkey">${p.key}</div>
      <h2 style="margin-top:4px">${esc(p.name)}</h2><p class="muted" style="margin:2px 0 0;font-size:12.5px">${esc(p.desc)}</p>
      <div class="stats"><span>负责人 <b>${p.owner}</b></span><span>成员 <b>${p.members.length}</b></span><span>需求 <b>${p.reqs}</b></span><span>运行 <b>${p.runs}</b></span></div></a>`).join('')}</div></div>`;
}
function projectDetail(key) {
  const p = DATA.projects.find(x => x.key === key) || DATA.projects[0];
  if (!isMember()) return forbidden();
  const owner = USERS[state.user].role === 'owner';
  const rows = p.members.map(m => `<div class="row" style="grid-template-columns:28px 1fr 140px 40px;cursor:default">
    <span class="avatar">${m.name[0]}</span><span class="t1">${m.name}</span>${badge([m.role === 'owner' ? 'accent' : 'neutral', 'user', ROLE_LABEL[m.role]])}
    ${owner && m.role !== 'owner' ? `<button class="btn btn-sm btn-ghost btn-icon hover-act" type="button" aria-label="移除 ${m.name}" data-act="todo">${ic('user-minus')}</button>` : '<span></span>'}</div>`).join('');
  return `<div class="page"><div class="page-head"><div><div class="pkey">${p.key}</div><h1>${esc(p.name)}</h1><p>${esc(p.desc)}</p></div>
    <div class="actions">${owner ? `<button class="btn btn-primary" type="button" data-act="todo">${ic('user-plus')}添加成员</button>` : ''}</div></div>
    <div class="panel"><div class="panel-head"><div class="tabs"><button class="tab on" type="button">成员<span class="n">${p.members.length}</span></button>
      <a class="tab" href="#/requirements">需求<span class="n">${p.reqs}</span></a><a class="tab" href="#/runs">运行<span class="n">${p.runs}</span></a></div>
      ${owner ? '' : '<span class="faint ml-auto" style="font-size:12.5px">只有 owner 可以管理成员</span>'}</div>
      <div class="rows">${rows}</div></div></div>`;
}

const PAGES = {
  assistant: { title: '研发助理', side: assistantSide, main: assistantMain, crumbs: () => ['研发助理'] },
  projects: { title: '项目', main: projectsMain, crumbs: id => id ? ['项目', id] : ['项目'] },
  requirements: { title: '需求', main: guard(reqMain), crumbs: id => id ? ['需求', id] : ['需求'] },
  runs: { title: '运行', main: guard(runsMain), crumbs: id => id ? ['运行', id] : ['运行'] },
  roadmap: { title: '功能地图', main: roadmapMain, crumbs: () => ['功能地图'] },
};

/* requirements: list */
const REQ_TABS = [['all', '全部'], ['pending', '待澄清'], ['clarified', '已澄清'], ['active', '进行中'], ['done', '已完成']];
state.reqTab = 'all';
state.accepted = new Set();
function reqMain(id) { return id ? reqDetail(id) : reqList(); }
function reqList() {
  const all = DATA.requirements;
  const n = k => k === 'all' ? all.length : all.filter(r => r.status === k).length;
  const list = all.filter(r => state.reqTab === 'all' || r.status === state.reqTab);
  const rows = list.length ? list.map(r => `<a class="row" style="grid-template-columns:72px 1fr 104px 88px 80px" href="#/requirements/${r.id}">
    <span class="mono faint">${r.id}</span><span class="t1">${esc(r.title)}</span>${reqBadge(r.status)}
    <span class="t2"><span class="avatar">${r.assignee[0]}</span>${r.assignee}</span><span class="faint" style="font-size:12.5px">${r.ago}</span></a>`).join('')
    : `<div class="empty"><div class="big">${ic('tray')}</div><h2>这里还没有需求</h2><p>在研发助理里说一句需求，或点击「新建需求」</p></div>`;
  const tabs = REQ_TABS.map(([k, l]) => `<button class="tab ${state.reqTab === k ? 'on' : ''}" type="button" role="tab" aria-selected="${state.reqTab === k}" data-reqtab="${k}">${l}<span class="n">${n(k)}</span></button>`).join('');
  return `<div class="page"><div class="page-head"><div><h1>需求</h1><p>${state.project} · 一句话需求经 AI 澄清、人工采纳后进入交付</p></div>
    <div class="actions"><button class="btn btn-icon" type="button" aria-label="刷新" data-act="todo">${ic('arrow-clockwise')}</button>
    <button class="btn btn-primary" type="button" data-act="todo">${ic('plus')}新建需求</button></div></div>
    <div class="panel"><div class="panel-head"><div class="tabs" role="tablist">${tabs}</div>
    <div class="search ml-auto">${ic('magnifying-glass')}<input class="input" placeholder="搜索编号或标题" aria-label="搜索需求"></div></div>
    <div class="rows">${rows}</div><div class="panel-foot">共 ${list.length} 条<span class="ml-auto mono">‹ 1 ›</span></div></div></div>`;
}

/* requirements: detail */
function clarPanel(r, acc) {
  const c = r.clar;
  if (!c) return `<div class="panel"><div class="empty"><div class="big">${ic('magic-wand')}</div><h2>还没有澄清结果</h2><p>让 AI 把一句话整理成用户故事、验收标准和任务</p><button class="btn btn-primary" type="button" data-act="todo">${ic('magic-wand')}AI 澄清</button></div></div>`;
  const dis = acc ? 'disabled' : '';
  const list = (arr, p) => arr.map((a, i) => `<li><label><input type="checkbox" checked ${dis}><span><b class="mono">${p}${i + 1}</b> ${esc(a)}</span></label></li>`).join('');
  const foot = acc
    ? `<button class="btn" type="button" data-act="todo">${ic('code')}发起代码运行</button>`
    : `<button class="btn" type="button" data-act="todo">${ic('arrow-clockwise')}重新澄清</button><button class="btn btn-primary" type="button" data-accept="${r.id}">${ic('check')}采纳并落库</button>`;
  return `<div class="panel"><div class="panel-head"><h2>澄清结果</h2><span class="faint">来自</span><a class="mono" href="#/runs/${c.run}" style="color:var(--accent)">${c.run}</a>
    ${badge(['success', 'check', '结构校验通过'])}${acc ? `<span class="ml-auto">${badge(['accent', 'seal-check', '已采纳'])}</span>` : ''}</div>
    <div class="panel-body"><p class="sec-title">用户故事</p><p style="margin:0 0 14px">${esc(c.story)}</p>
    <p class="sec-title">验收标准</p><ul class="checks">${list(c.ac, 'AC')}</ul>
    <p class="sec-title">任务</p><ul class="checks">${list(c.tasks, 'T')}</ul></div>
    <div class="run-foot">${foot}</div></div>`;
}
function reqDetail(id) {
  const r = findReq(id) || DATA.requirements[0];
  const acc = state.accepted.has(r.id);
  const status = acc ? 'clarified' : r.status;
  const runs = r.runs.length ? r.runs.map(x => { const run = findRun(x); return `<div class="side-item" data-run="${x}" role="button" tabindex="0" style="margin:0"><span class="mono">${x}</span><span class="faint">${KIND[run.kind][1]}</span><span class="ml-auto">${runBadge(run.state)}</span></div>`; }).join('') : '<p class="faint">暂无</p>';
  return `<div class="page"><div class="page-head"><div><div class="mono faint">${r.id}</div><h1>${esc(r.title)}</h1></div><div class="actions">${reqBadge(status)}</div></div>
    <div class="split"><div class="panel panel-body"><p class="sec-title">原始需求（一句话）</p><blockquote class="quote">${esc(r.raw)}</blockquote>
      <dl class="kv"><dt>负责人</dt><dd>${r.assignee}</dd><dt>创建人</dt><dd>${r.creator}</dd><dt>创建时间</dt><dd>${r.ago}</dd></dl>
      <p class="sec-title" style="margin-top:16px">关联运行</p>${runs}</div><div class="req-right">${clarPanel(r, acc)}${specPanel(r)}</div></div></div>`;
}

/* runs: list */
function runsMain(id) { return id ? runDetail(id) : runList(); }
function runList() {
  const ok = DATA.runs.filter(r => r.state === 'succeeded').length;
  const rows = DATA.runs.map(r => {
    const [kIcon, kLabel] = KIND[r.kind];
    const prog = r.repairs ? `<span class="mono">修复 ${r.repairs[0]}/${r.repairs[1]}</span>` : '<span class="faint">—</span>';
    return `<a class="row" style="grid-template-columns:28px 1fr 112px 88px 64px 32px" href="#/runs/${r.id}">
      <span class="ico-box">${ic(kIcon)}</span>
      <span style="min-width:0"><div class="t1"><span class="mono">${r.id}</span> · ${esc(r.title)}</div>
        <div class="t2"><span>${kLabel}</span>${r.req ? `<span class="mono">${r.req}</span>` : ''}<span>责任人 ${r.resp}</span><span>${r.runner}</span></div></span>
      ${runBadge(r.state)}${prog}<span class="mono faint">${r.dur}</span>
      <span class="hover-act" aria-hidden="true">${ic('eye')}</span></a>`;
  }).join('');
  return `<div class="page"><div class="page-head"><div><h1>运行</h1><p>每一次 AI 行为都是一次运行：输入、调用、验证和停止原因都可追溯</p></div>
    <div class="actions"><span class="chip">成功率 <b class="mono">${Math.round(ok / DATA.runs.length * 100)}%</b></span>
    <button class="btn btn-icon" type="button" aria-label="刷新" data-act="todo">${ic('arrow-clockwise')}</button></div></div>
    <div class="panel"><div class="panel-head"><div class="tabs"><button class="tab on" type="button">全部<span class="n">${DATA.runs.length}</span></button>
      <button class="tab" type="button">进行中<span class="n">1</span></button><button class="tab" type="button">待我处理<span class="n">2</span></button></div>
      <div class="search ml-auto">${ic('magnifying-glass')}<input class="input" placeholder="编号、需求或 Trace ID" aria-label="搜索运行"></div></div>
    <div class="rows">${rows}</div><div class="panel-foot">共 ${DATA.runs.length} 条<span class="ml-auto mono">‹ 1 ›</span></div></div></div>`;
}

/* runs: detail */
const STEP_LABEL = { ready: '就绪', executing: '执行', verifying: '验证', feedback: '反馈', repairing: '修复' };
const STEP_ICON = { done: 'check', fail: 'x', current: 'circle-notch' };
const GATE = { pass: ['success', 'check', ''], fail: ['error', 'x', ''], run: ['info', 'lamp', ''], wait: ['neutral', 'clock', ''] };
state.cycle = null;
function cycleView(c) {
  const loop = c.loop.map((s, i) => s.t === 'model'
    ? `<div class="loop-row"><span class="mono faint">${i + 1}</span><span class="chip">${ic('cpu')}model</span><span>${esc(s.d)}</span>${tok(s.tok)}<span class="mono faint">${s.ms}ms</span></div>`
    : `<div class="loop-row"><span class="mono faint">${i + 1}</span><span class="chip">${ic('wrench')}tool</span><span><span class="mono">${s.name}</span> <span class="faint mono">${esc(s.arg)}</span></span>${badge(['success', 'shield-check', '白名单'])}<span class="mono faint">${s.ms}ms</span></div>`).join('');
  const gates = c.verify.map(([n, s, d], i) => { const [t, g] = GATE[s]; return badge([t, g, `${i + 1} ${n}${d ? ' · ' + d : ''}`]); }).join('');
  const dec = c.decision
    ? `${badge(['warn', 'arrows-clockwise', '决策：repair'])} <span class="muted">原因：${esc(c.reason)}</span>`
    : `${badge(['info', 'lamp', '等待验证结果'])} <span class="muted">${esc(c.reason)}</span>`;
  return `<details class="fold" open><summary>${ic('caret-right')}工具调用循环（Harness 层）<span class="faint">${c.rounds} 轮 · 停止：${c.stop}</span></summary>${loop}</details>
    <details class="fold" open><summary>${ic('caret-right')}三关验证</summary><div class="gates">${gates}</div></details>
    <details class="fold" open><summary>${ic('caret-right')}循环决策</summary><div class="decision">${dec}</div></details>
    <details class="fold"><summary>${ic('caret-right')}代码差异<span class="faint mono">orders/refund.py</span></summary><pre class="diff"><span class="d">-    if amount &lt;= 0:</span>
<span class="a">+    if amount &lt;= 0 or amount &gt; order.paid - order.refunded:</span>
<span class="a">+        raise RefundError("REFUND_AMOUNT_EXCEEDED", status=422)</span></pre></details>`;
}
function runDetail(id) {
  const r = findRun(id) || DATA.runs[0];
  const head = `<div class="run-head"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><span class="mono faint">${r.id}</span><h1 style="font-size:18px;margin:0">${esc(r.title)}</h1>${runBadge(r.state)}<span class="ml-auto muted">责任人 ${r.resp}</span></div>
    <div class="t2 muted" style="display:flex;gap:14px;flex-wrap:wrap;font-size:12.5px"><span>${KIND[r.kind][1]}</span>${r.req ? `<a class="mono" href="#/requirements/${r.req}" style="color:var(--accent)">${r.req}</a>` : ''}<span>Runner ${r.runner}</span><span>发起人 ${r.initiator}</span><span>耗时 <span class="mono">${r.dur}</span></span><span>Token ${tok(r.tokens)}</span>
    ${r.trace ? `<span>trace <span class="mono">${r.trace.slice(0, 4)}…${r.trace.slice(-4)}</span></span>` : ''}${r.repairs ? `<span>修复 <span class="mono">${r.repairs[0]}/${r.repairs[1]}</span></span>` : ''}</div></div>`;
  if (r.kind === 'workflow') {
    const steps = (DATA_WF[r.id] || []).map(stepCard).join('');
    const spec = r.spec ? DATA_SPECS.find(x => x.id === r.spec) : null;
    return `<div class="page"><div class="panel">${head}
      <div class="wf-steps">${steps || '<p class="faint" style="padding:0;margin:0">还没有步骤</p>'}</div>
      <div class="run-foot"><button class="btn" type="button" data-artifact="${r.id}">${ic('package')}产物</button>${spec ? `<a class="btn btn-soft" href="#/specs/${spec.id}">${ic('scroll')}查看规格包 v${spec.version}</a>` : ''}</div></div></div>`;
  }
  if (!r.cycles) {
    const why = r.stopReason ? `<div class="panel-body">${badge(['warn', 'hand-palm', '停止原因'])} <span class="muted">${esc(r.stopReason)}</span></div>` : `<div class="panel-body muted">该运行没有交付循环（${KIND[r.kind][1]}类运行只跑结构校验）。</div>`;
    return `<div class="page"><div class="panel">${head}${why}</div></div>`;
  }
  const chain = r.chain.map(([s, st, why]) => `<div class="step" data-s="${st}"><span class="node">${ic(STEP_ICON[st])}</span><span>${STEP_LABEL[s]}</span>${why ? `<span class="why">${esc(why)}</span>` : ''}</div>`).join('');
  const cur = state.cycle || r.cycles[r.cycles.length - 1].seq;
  const list = r.cycles.map(c => `<button class="side-item ${c.seq === cur ? 'on' : ''}" type="button" data-cycle="${c.seq}" style="margin:0;border:0;background:${c.seq === cur ? 'var(--selected)' : 'none'};width:100%">Cycle #${c.seq}${c.decision ? '' : '<span class="lamp ml-auto" style="color:var(--info)"></span>'}</button>`).join('');
  return `<div class="page"><div class="panel">${head}<div class="chain" aria-label="交付循环状态链">${chain}</div>
    <div class="cycles"><div class="cyc-list">${list}</div><div class="cyc-detail">${cycleView(r.cycles.find(c => c.seq === cur))}</div></div>
    <div class="run-foot"><button class="btn" type="button" data-act="todo">${ic('hand-palm')}转人工</button><button class="btn btn-danger" type="button" data-act="todo">${ic('x')}取消</button></div></div></div>`;
}

/* roadmap */
function roadmapMain() {
  const cards = DATA.roadmap.map(([ver, t, d, st]) => {
    const now = st === 'now';
    const tag = now ? badge(['accent', 'lamp', '当前版本']) : badge(['success', 'check', '已完成']);
    return `<div class="panel wk${now ? ' now' : ''}"><div class="n">${ver}</div><h2>${t}</h2><p>${d}</p>${tag}</div>`;
  }).join('');
  return `<div class="page"><div class="page-head"><div><h1>功能地图</h1><p>版本沿一条主路径演进：需求 → 规格 → 受控代码变更</p></div></div>
    <div class="lanes">${cards}</div></div>`;
}

/* ===== SECTION: drawer ===== */
function openDrawer(html) {
  const d = $('#drawer');
  d.innerHTML = html;
  d.hidden = false;
}
function closeDrawer() { $('#drawer').hidden = true; }

/* ===== SECTION: router & shell ===== */
function parse() {
  const h = location.hash.startsWith('#/') ? location.hash.slice(2) : 'assistant';
  const [path, qs] = h.split('?');
  const [page, id] = path.split('/');
  const query = {};
  if (qs) new URLSearchParams(qs).forEach((v, k) => { query[k] = v; });
  return { page: PAGES[page] ? page : 'assistant', id: id ? decodeURIComponent(id) : null, query };
}

function renderTopRight() {
  const u = USERS[state.user];
  const items = Object.entries(USERS).map(([k, v]) => `
    <button type="button" role="menuitemradio" aria-checked="${k === state.user}" class="menu-item" data-user="${k}">
      <span class="avatar">${v.initial}</span><span>${v.name}</span><span class="faint">${v.label}</span>${k === state.user ? ic('check', 'ml-auto') : ''}
    </button>`).join('');
  $('#topRight').innerHTML = `
    <span class="chip mono">${ic('folders')} ${state.project}</span>
    <div class="idmenu">
      <button type="button" class="btn btn-ghost" id="idBtn" aria-haspopup="menu" aria-expanded="false">
        <span class="avatar">${u.initial}</span>${u.name}<span class="faint">${u.label}</span>${ic('caret-down')}
      </button>
      <div class="menu" id="idMenu" role="menu" hidden>
        <div class="menu-note">${ic('flask')} 开发身份 · 正式鉴权上线后替换</div>${items}
      </div>
    </div>`;
}

function render() {
  const { page, id, query } = parse();
  if (page === 'knowledge' && query.doc) {
    state.kbDoc = query.doc;
    state.kbChunk = query.chunk || null;
    state.kbTab = 'doc';
    history.replaceState(null, '', '#/knowledge');
  }
  const p = PAGES[page];
  document.querySelectorAll('[data-nav]').forEach(a => {
    const on = a.dataset.nav === page;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $('#side').innerHTML = p.side ? p.side(id) : '';
  $('#app').classList.toggle('no-side', !p.side);
  const crumbs = p.crumbs ? p.crumbs(id) : [p.title];
  $('#crumbs').innerHTML = crumbs.map((c, i) => i < crumbs.length - 1 ? `<span>${c}</span>${ic('caret-right')}` : `<b>${c}</b>`).join('');
  $('#main').innerHTML = p.main(id);
  if (p.mount) p.mount(id);
  renderTopRight();
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  $('#themeBtn').innerHTML = ic(state.theme === 'dark' ? 'sun' : 'moon');
}

document.addEventListener('click', e => {
  const idBtn = e.target.closest('#idBtn');
  const menu = $('#idMenu');
  if (idBtn) {
    const open = menu.hidden;
    menu.hidden = !open;
    idBtn.setAttribute('aria-expanded', String(open));
    return;
  }
  const pick = e.target.closest('[data-user]');
  if (pick) {
    state.user = pick.dataset.user;
    localStorage.setItem('sc.user', state.user);
    render();
    toast(`已切换身份：${USERS[state.user].name}`);
    return;
  }
  if (menu && !menu.hidden && !e.target.closest('.idmenu')) menu.hidden = true;
  if (e.target.closest('#themeBtn')) {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('sc.theme', state.theme);
    applyTheme();
  }
  if (e.target.closest('[data-close-drawer]')) { closeDrawer(); return; }
  const tab = e.target.closest('[data-reqtab]');
  if (tab) { state.reqTab = tab.dataset.reqtab; render(); return; }
  const accept = e.target.closest('[data-accept]');
  if (accept) { state.accepted.add(accept.dataset.accept); render(); toast('已采纳：验收标准与任务已落库，记录事件 requirement.clarification_accepted'); return; }
  const cyc = e.target.closest('[data-cycle]');
  if (cyc) { state.cycle = Number(cyc.dataset.cycle); render(); return; }
  const run = e.target.closest('[data-run]');
  if (run) { openRunDrawer(run.dataset.run); return; }
  if (e.target.closest('[data-act=todo]')) toast('原型演示：该操作在实现阶段接入后端');
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const el = e.target.closest('[role=button][data-run]');
  if (el) { e.preventDefault(); el.click(); }
});
function openRunDrawer(id) {
  const r = findRun(id);
  if (!r) return;
  openDrawer(`<div class="panel-head"><span class="mono">${r.id}</span>${runBadge(r.state)}<button class="btn btn-ghost btn-icon ml-auto" type="button" aria-label="关闭" data-close-drawer>${ic('x')}</button></div>
    <div class="panel-body"><h2 style="margin-bottom:12px">${esc(r.title)}</h2>
    <dl class="kv"><dt>类型</dt><dd>${KIND[r.kind][1]}</dd><dt>需求</dt><dd class="mono">${r.req || '—'}</dd><dt>Runner</dt><dd>${r.runner}</dd>
    <dt>发起人</dt><dd>${r.initiator}</dd><dt>责任人</dt><dd>${r.resp}</dd><dt>耗时</dt><dd class="mono">${r.dur}</dd><dt>Token</dt><dd>${tok(r.tokens)}</dd>
    <dt>验证</dt><dd>${r.kind === 'clarify' ? badge(['success', 'check', '结构校验通过']) : runBadge(r.state)}</dd></dl>
    <a class="btn btn-soft" style="margin-top:16px" href="#/runs/${r.id}">${ic('arrow-square-out')}查看完整运行</a></div>`);
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const menu = $('#idMenu');
  if (menu && !menu.hidden) { menu.hidden = true; $('#idBtn').focus(); return; }
  if (!$('#drawer').hidden) closeDrawer();
});
window.addEventListener('hashchange', () => { closeDrawer(); render(); $('#main').focus({ preventScroll: true }); });

/* ShipCycle v2 prototype additions: knowledge base, spec packages, workflow steps, artifact drawer.
 * Loaded after app.js; reuses its globals (state, PAGES, badge, ic, esc, render, toast, openDrawer). */

/* ===== SECTION: mock data ===== */
const KB_TYPE = { api_spec: '接口规范', db_dictionary: '数据字典', coding_standard: '编码规范', incident: '故障复盘', other: '其他' };
const KB_STATUS = { active: ['success', 'check', '生效'], draft: ['warn', 'pencil-simple', '草案'], deprecated: ['neutral', 'x', '已废弃'] };
const WF_STEP_LABEL = { analyze: '分析', design: '设计', review: '评审' };
const WF_STEP_TONE = {
  pending: ['neutral', 'clock', '待执行'], running: ['info', 'lamp', '执行中'], passed: ['success', 'check', '通过'],
  failed: ['error', 'warning-circle', '未通过'], gap: ['warn', 'question', '知识缺口'],
};
const SPEC_TONE = { draft: ['accent', 'pencil-simple', '草稿'], confirmed: ['success', 'seal-check', '已确认'], superseded: ['neutral', 'x', '已作废'] };
const ROLE_RANK = { viewer: 0, developer: 1, maintainer: 2, owner: 3 };
const DATA_KB = {
  docs: [
    { id: 'doc_api', slug: 'api-standards', title: '支付中心 REST API 规范', type: 'api_spec', version: '2026.11', status: 'active', role: 'viewer', source: 'wiki://pay/api-standards', chunks: 7, model: 'fake-hash-1024', hash: 'b6f1c0d2a8e94f7c', updated: '3 天前',
      content: [
        { id: 'chk_api_2', seq: 2, path: '支付中心 REST API 规范 > 2 分页与筛选', lines: '12-18', text: '- 列表接口的分页参数固定为 `page` 与 `page_size`。\n- `page_size` 默认 20，最大 100；超过 100 按 100 处理，不报错。' },
        { id: 'chk_api_32', seq: 6, path: '支付中心 REST API 规范 > 3 错误响应 > 3.2 错误码', lines: '30-36', text: '- 失败码使用大写下划线风格，例如 `REFUND_AMOUNT_EXCEEDED`、`ORDER_NOT_FOUND`。\n- 常见 HTTP 状态码映射：业务校验失败 422；鉴权失败 401；资源不存在 404。' },
      ] },
    { id: 'doc_db', slug: 'db-dictionary', title: '支付中心数据库字典', type: 'db_dictionary', version: '2026.10', status: 'active', role: 'viewer', source: 'wiki://pay/db-dictionary', chunks: 6, model: 'fake-hash-1024', hash: '3e9a71c4d0f25b18', updated: '5 天前',
      content: [
        { id: 'chk_db_bal', seq: 3, path: '支付中心数据库字典 > 可退余额', lines: '19-23', text: '可退余额 = `paid_amount - refunded_amount`，即实付金额减去已退金额。\n- 可退余额不单独存列，按公式实时计算，避免双写不一致。' },
      ] },
    { id: 'doc_rules', slug: 'refund-rules', title: '退款业务规则', type: 'other', version: '2026.11', status: 'active', role: 'viewer', source: 'wiki://pay/refund-rules', chunks: 5, model: 'fake-hash-1024', hash: '9c41d7e2b5a03f66', updated: '2 天前',
      content: [
        { id: 'chk_rules_amt', seq: 1, path: '退款业务规则 > 退款金额', lines: '7-10', text: '- 退款金额不得超过可退余额；可退余额按 `paid_amount - refunded_amount` 计算。\n- 超额退回返回 422 与 `REFUND_AMOUNT_EXCEEDED`，余额保持不变。' },
      ] },
    { id: 'doc_secret', slug: 'settlement-secrets', title: '对账与密钥管理 SOP', type: 'other', version: '2.1', status: 'active', role: 'maintainer', source: 'wiki://pay/settlement-secrets', chunks: 5, model: 'fake-hash-1024', hash: '7a2b9f0c1e4d83aa', updated: '1 周前',
      content: [
        { id: 'chk_secret_rot', seq: 2, path: '对账与密钥管理 SOP > 密钥轮换', lines: '7-11', text: '- 对账密钥每 90 天轮换一次，轮换窗口由值班维护者提前一周在群里公告。\n- 轮换完成后旧密钥立刻吊销，不保留备用副本。' },
      ] },
  ],
  search: {
    query: '退款金额超过可退余额返回什么错误码', k: 5, min: 0.20, model: 'fake-hash-1024',
    hits: [
      { id: 'chk_rules_amt', doc: 'doc_rules', title: '退款业务规则', ver: '2026.11', type: 'other', score: 0.458, path: '退款业务规则 > 退款金额', lines: '7-10', text: '- 退款金额不得超过可退余额；可退余额按 `paid_amount - refunded_amount` 计算。\n- 超额退回返回 422 与 `REFUND_AMOUNT_EXCEEDED`，余额保持不变。' },
      { id: 'chk_api_32', doc: 'doc_api', title: '支付中心 REST API 规范', ver: '2026.11', type: 'api_spec', score: 0.243, path: '支付中心 REST API 规范 > 3 错误响应 > 3.2 错误码', lines: '30-36', text: '- 失败码使用大写下划线风格，例如 `REFUND_AMOUNT_EXCEEDED`、`ORDER_NOT_FOUND`。\n- 常见 HTTP 状态码映射：业务校验失败 422；鉴权失败 401；资源不存在 404。' },
    ],
  },
  gap: { query: '跨境结算的汇率锁定规则是什么', reason: '没有找到足够相关的资料（最高分 0.14 低于阈值 0.20）' },
};
const EVAL_MOCK = {
  id: 'evr_01', model: 'fake-hash-1024', k: 5, history: ['10 分钟前 · 12/13', '昨天 · 11/13'],
  metrics: { total: 13, passed: 12, hit_at_k: 0.92, recall_at_k: 0.81, full_hit: 0.67, gap_accuracy: 1.0, leak_count: 0, denied_correct: 1 },
  rows: [
    { id: 'q1', q: '退款金额超过可退余额时返回什么错误码和 HTTP 状态码？', who: 'daniel', actual: '2 条命中', hits: ['refund-rules · 退款金额', 'api-standards · 错误码'], ok: true, why: '符合预期' },
    { id: 'q2', q: '列表接口的分页参数叫什么，默认值和上限是多少？', who: 'daniel', actual: '1 条命中', hits: ['api-standards · 分页'], ok: true, why: '符合预期' },
    { id: 'q3', q: '可退余额怎么计算？', who: 'daniel', actual: '2 条命中', hits: ['db-dictionary · 可退余额'], ok: true, why: '符合预期' },
    { id: 'q4', q: '退款相关的数据库字段有哪些？', who: 'daniel', actual: '3 条命中', hits: ['db-dictionary · pay_refunds'], ok: true, why: '符合预期' },
    { id: 'q5', q: '重复退款故障的根因是什么？', who: 'daniel', actual: '3 条命中', hits: ['incident-2026-09 · 根因'], ok: true, why: '符合预期' },
    { id: 'q6', q: '接口错误响应体的统一结构是什么？', who: 'daniel', actual: '1 条命中', hits: ['api-standards · 错误结构'], ok: true, why: '符合预期' },
    { id: 'q7', q: '合并前的代码检查包含哪些？', who: 'daniel', actual: '1 条命中', hits: ['coding-standards · 合并前检查'], ok: true, why: '符合预期' },
    { id: 'q8', q: '跨境结算的汇率锁定规则是什么？', who: 'daniel', actual: '知识缺口', hits: [], ok: true, why: '符合预期' },
    { id: 'q9', q: '对账密钥的轮换周期是多久？', who: 'daniel', actual: '知识缺口', hits: [], ok: true, why: '符合预期' },
    { id: 'q9b', q: '对账密钥的轮换周期是多久？', who: 'oliver', actual: '2 条命中', hits: ['settlement-secrets · 密钥轮换'], ok: true, why: '符合预期' },
    { id: 'q10', q: '旧版退款接口 v1 的 REFUND_FAILED 错误码如何定义？', who: 'daniel', actual: '1 条命中', hits: ['api-standards · 1 命名与路径'], ok: false, why: '期望知识缺口，但返回了 1 条命中' },
    { id: 'q11', q: '商城商品的 SKU 编码规则是什么？', who: 'daniel', actual: '知识缺口', hits: [], ok: true, why: '符合预期' },
    { id: 'q12', q: '退款接口的分页参数是什么？', who: 'guest', actual: '被拒绝', hits: [], ok: true, why: '以该身份无权检索，符合预期' },
  ],
};
const SPEC_BODY = {
  story: '作为客服专员，我希望发起退款时校验金额不超过可退余额，以便避免超额退款造成资损。',
  ac: ['【正常】未超额：假如可退余额为 100 元，当客服发起 60 元退款，那么返回 200 且可退余额变为 40 元',
    '【边界】恰好退完：假如可退余额为 40 元，当发起 40 元退款，那么返回 200 且可退余额变为 0',
    '【异常】超额退款：假如可退余额为 40 元，当发起 41 元退款，那么返回 422，错误码 REFUND_AMOUNT_EXCEEDED'],
  open: [],
  contract: {
    method: 'POST', path: '/api/v1/refunds', summary: '发起退款',
    req: [['请求体', 'order_id', 'string', '是', '订单号'], ['请求体', 'amount', 'integer', '是', '退款金额，整数分']],
    res: [[201, 'refund_id', 'string', '是', '退款单号'], [201, 'status', 'string', '是', '退款状态']],
    errors: [['REFUND_AMOUNT_EXCEEDED', 422, '超过可退余额'], ['REFUND_AMOUNT_INVALID', 422, '金额不是正整数分']],
  },
  tasks: ['[后端] 校验函数（domain；预估 2h）', '[后端] 接入接口（router；预估 2h）', '[测试] 三类用例（pytest；预估 2h）'],
  review: { verdict: 'approve', summary: '契约与错误码符合规范，验收标准覆盖三类场景', issues: [{ severity: 'minor', area: '幂等', description: '接口未要求 Idempotency-Key', refs: [2], suggestion: '在请求头约定中补充幂等键' }] },
  citations: [
    { ref: 1, doc: 'doc_rules', chunk: 'chk_rules_amt', title: '退款业务规则', ver: '2026.11', path: '退款业务规则 > 退款金额', l1: 7, l2: 10 },
    { ref: 2, doc: 'doc_api', chunk: 'chk_api_32', title: '支付中心 REST API 规范', ver: '2026.11', path: '支付中心 REST API 规范 > 3 错误响应 > 3.2 错误码', l1: 30, l2: 36 },
    { ref: 3, doc: 'doc_secret', chunk: 'chk_secret_rot', title: '对账与密钥管理 SOP', ver: '2.1', path: '对账与密钥管理 SOP > 密钥轮换', l1: 7, l2: 11, minRole: 'maintainer' },
  ],
};
const DATA_SPECS = [
  { id: 'spec_1', req: 'PAY-12', title: '退款接口增加金额上限校验', version: 1, status: 'draft', run: 'PAY-R-12',
    hash: '8f2c4e7a91d0b3c6e5a74f2d9b1c8e3a5d6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b', trace: '4f2a8c0e1b7d4e6a9f3c2d5b8a1e9c1e',
    creator: 'Daniel', created: '12 分钟前', confirmer: null, confirmedAt: null, ...SPEC_BODY },
  { id: 'spec_2', req: 'PAY-10', title: '对账文件支持按商户拆分', version: 1, status: 'superseded', run: 'PAY-R-10',
    hash: '1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6', trace: '9b8a7c6d5e4f3a2b1c0d9e8f7a6b5c4d',
    creator: 'Oliver', created: '3 天前', confirmer: 'Oliver', confirmedAt: '2 天前', ...SPEC_BODY },
  { id: 'spec_3', req: 'PAY-10', title: '对账文件支持按商户拆分', version: 2, status: 'confirmed', run: 'PAY-R-10',
    hash: '5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6', trace: '9b8a7c6d5e4f3a2b1c0d9e8f7a6b5c4d',
    creator: 'Oliver', created: '2 天前', confirmer: 'Henry', confirmedAt: '1 天前', ...SPEC_BODY },
];
const CITE_RULES = { ref: 1, doc: 'doc_rules', chunk: 'chk_rules_amt', title: '退款业务规则', ver: '2026.11', path: '退款业务规则 > 退款金额', l1: 7, l2: 10 };
const CITE_API = { ref: 2, doc: 'doc_api', chunk: 'chk_api_32', title: '支付中心 REST API 规范', ver: '2026.11', path: '支付中心 REST API 规范 > 3 错误响应 > 3.2 错误码', l1: 30, l2: 36 };
const CITE_SECRET = { ref: 3, doc: 'doc_secret', chunk: 'chk_secret_rot', title: '对账与密钥管理 SOP', ver: '2.1', path: '对账与密钥管理 SOP > 密钥轮换', l1: 7, l2: 11, minRole: 'maintainer' };
const DATA_WF = {
  'PAY-R-12': [
    { key: 'analyze', seq: 1, status: 'passed', attempts: [
      { n: 1, status: 'failed', tokens: '90 + 40', query: '退款接口增加金额上限校验 退款不能超过原订单金额 业务规则 验收标准 约束',
        gate: { passed: false, errors: [{ loc: ['citations', 0], msg: '引用编号 9 超出证据范围 1..5' }] }, feedback: null,
        evidence: [{ ...CITE_RULES, ref: 1 }], outputHtml: '' },
      { n: 2, status: 'passed', tokens: '96 + 52', query: '退款接口增加金额上限校验 退款不能超过原订单金额 业务规则 验收标准 约束',
        gate: { passed: true, errors: [] },
        feedback: '上面的 json 没有通过格式校验，问题如下：\n- citations.0：引用编号 9 超出证据范围 1..5\n只修正这些问题，其余保持不变，重新输出完整 json。',
        evidence: [{ ...CITE_RULES, ref: 1 }, { ...CITE_API, ref: 2 }],
        outputHtml: `<p style="margin:0 0 8px">${SPEC_BODY.story}</p><ul class="checks">${SPEC_BODY.ac.map((a, i) => `<li><span class="mono">AC${i + 1}</span><span>${esc(a)}</span></li>`).join('')}</ul>` },
    ] },
    { key: 'design', seq: 2, status: 'passed', attempts: [
      { n: 1, status: 'passed', tokens: '140 + 88', query: '退款接口增加金额上限校验 作为客服专员，我希望发起退款时校验金额不超过可退余额… 接口 契约 路径 参数 响应 错误码 分页 数据库 字段',
        gate: { passed: true, errors: [] }, feedback: null, evidence: [{ ...CITE_RULES, ref: 1 }, { ...CITE_API, ref: 2 }],
        outputHtml: contractHtml(SPEC_BODY.contract) + `<ul class="checks">${SPEC_BODY.tasks.map((t, i) => `<li><span class="mono">T${i + 1}</span><span>${esc(t)}</span></li>`).join('')}</ul>` },
    ] },
    { key: 'review', seq: 3, status: 'passed', attempts: [
      { n: 1, status: 'passed', tokens: '150 + 60', query: 'POST /api/v1/refunds 发起退款 [后端] 校验函数（domain；预估 2h） [后端] 接入接口（router；预估 2h） [测试] 三类用例（pytest；预估 2h） 编码规范 评审 测试 错误码',
        gate: { passed: true, errors: [] }, feedback: null, evidence: [{ ...CITE_API, ref: 1 }, { ...CITE_RULES, ref: 2 }],
        outputHtml: `<p style="margin:0 0 8px">${badge(['success', 'check', 'approve'])} <span class="muted" style="margin-left:8px">${esc(SPEC_BODY.review.summary)}</span></p><ul class="checks"><li>${badge(['warn', 'warning', 'minor'])} <span><b>幂等</b>：接口未要求 Idempotency-Key（建议：在请求头约定中补充幂等键）<span class="mono faint"> 证据 2</span></span></li></ul>` },
    ] },
  ],
};

DATA_WF['PAY-R-10'] = [
  { key: 'analyze', seq: 1, status: 'passed', attempts: [{ n: 1, status: 'passed', tokens: '88 + 46', query: '对账文件支持按商户拆分 对账文件太大，按商户拆开 业务规则 验收标准 约束',
    gate: { passed: true, errors: [] }, feedback: null, evidence: [{ ...CITE_RULES, ref: 1 }],
    outputHtml: '<p style="margin:0">作为对账专员，我希望对账文件按商户拆分导出，以便各商户独立核对。</p>' }] },
  { key: 'design', seq: 2, status: 'passed', attempts: [{ n: 1, status: 'passed', tokens: '132 + 70', query: '对账文件支持按商户拆分 作为对账专员… 接口 契约 路径 参数 响应 错误码',
    gate: { passed: true, errors: [] }, feedback: null, evidence: [{ ...CITE_API, ref: 1 }], outputHtml: contractHtml(SPEC_BODY.contract) }] },
  { key: 'review', seq: 3, status: 'passed', attempts: [{ n: 1, status: 'passed', tokens: '140 + 48', query: '对账文件按商户拆分 编码规范 评审 测试 错误码',
    gate: { passed: true, errors: [] }, feedback: null, evidence: [{ ...CITE_API, ref: 1 }],
    outputHtml: `<p style="margin:0">${badge(['success', 'check', 'approve'])} <span class="muted" style="margin-left:8px">契约与规范一致</span></p>` }] },
];

/* ===== SECTION: state + helpers ===== */
state.kbTab = 'search';
state.kbDoc = 'doc_rules';
state.kbChunk = null;
state.kbSearch = 'hits';
state.specFilter = 'all';
state.specRunning = null;

const canSee = minRole => (ROLE_RANK[USERS[state.user].role] ?? -1) >= (ROLE_RANK[minRole || 'viewer'] ?? 0);
function kbBadge(status) { const [t, g, l] = KB_STATUS[status] || ['neutral', null, status]; return badge([t, g, l]); }
function specBadge(status) { const [t, g, l] = SPEC_TONE[status] || ['neutral', null, status]; return badge([t, g, l]); }
function wfStepBadge(status) { const [t, g, l] = WF_STEP_TONE[status] || ['neutral', null, status]; return badge([t, g, l]); }
function citeHtml(c) {
  if (c.redacted || !canSee(c.minRole)) {
    return `<span class="cite" data-redacted="true"><span class="mono">[${c.ref}]</span> 需要 ${c.minRole || 'maintainer'} 及以上角色查看</span>`;
  }
  return `<a class="cite" href="#/knowledge?doc=${c.doc}&chunk=${c.chunk || ''}"><span class="mono">[${c.ref}]</span> 《${esc(c.title)}》v${c.ver} · ${esc(c.path)} <span class="faint mono">（行 ${c.l1}-${c.l2}）</span></a>`;
}
function contractHtml(c) {
  const rows = [...c.req, ...c.res].map(([where, name, type, req, desc]) =>
    `<tr><td>${where}</td><td class="mono">${name}</td><td class="mono">${type}</td><td>${req}</td><td>${desc}</td></tr>`).join('');
  const errs = c.errors.map(([code, st, when]) => `<tr><td class="mono">${code}</td><td class="mono">${st}</td><td>${when}</td></tr>`).join('');
  return `<div class="contract"><div class="contract-head">${badge(['info', 'arrow-right', c.method])}<span class="mono">${c.path}</span><span class="muted">${esc(c.summary)}</span></div>
    <table class="contract-table"><thead><tr><th>位置</th><th>字段</th><th>类型</th><th>必填</th><th>说明</th></tr></thead><tbody>${rows}</tbody></table>
    <table class="contract-table"><thead><tr><th>错误码</th><th>HTTP 状态码</th><th>触发条件</th></tr></thead><tbody>${errs}</tbody></table></div>`;
}

/* ===== SECTION: knowledge page ===== */
function knowledgeSide() {
  const items = DATA_KB.docs.map(d => `<button class="side-item kb-doc ${state.kbDoc === d.id && state.kbTab === 'doc' ? 'on' : ''}" type="button" data-kbdoc="${d.id}">
    <span class="lbl">${esc(d.title)}</span>
    <span class="kb-doc-meta"><span class="mono faint">${KB_TYPE[d.type]} · v${d.version}</span>${kbBadge(d.status)}${d.role !== 'viewer' ? badge(['warn', 'lock-key', d.role + '+']) : ''}</span></button>`).join('');
  return `<div class="side-head"><h2>知识库</h2><button class="btn btn-sm btn-primary ml-auto" type="button" data-act="todo">${ic('plus')}新增文档</button></div>
    <div class="kb-filters"><span class="chip">${ic('funnel')}全部类型</span><span class="chip">${ic('funnel')}全部状态</span></div>
    <div class="search" style="padding:0 14px 8px;display:flex"><i class="ph ph-magnifying-glass"></i><input class="input" style="width:100%" placeholder="搜索标题或 slug" aria-label="搜索文档"></div>
    <div class="kb-doclist">${items}</div>`;
}
function kbSearchView() {
  const gap = state.kbSearch === 'gap';
  const s = DATA_KB.search;
  const results = gap
    ? `<div class="gap-banner" role="status">${ic('warning-circle')}<div><b>知识缺口</b><span>${esc(DATA_KB.gap.reason)}</span><span class="faint">建议补充与问题相关的规范、字段口径或故障记录后再试。</span></div></div>`
    : s.hits.map(h => `<article class="result-card"><header><span class="mono kb-score">${h.score.toFixed(3)}</span><b>${esc(h.title)}</b><span class="mono faint">v${h.ver}</span><span class="faint">${KB_TYPE[h.type]}</span><button class="btn btn-sm ml-auto" type="button" data-kbopen="${h.doc}" data-kbchunk="${h.id}">查看原文</button></header>
        <div class="kb-loc"><span class="mono">${esc(h.path)}</span><span class="faint mono">行 ${h.lines}</span></div><p class="kb-snippet">${esc(h.text)}</p></article>`).join('');
  return `<div class="panel"><div class="kb-searchbar"><div class="search kb-search-input">${ic('magnifying-glass')}<input class="input" value="${esc(gap ? DATA_KB.gap.query : s.query)}" aria-label="检索问题"></div>
    <button class="btn btn-primary" type="button" data-kbsearch="hits">${ic('magnifying-glass')}检索</button>
    <button class="btn" type="button" data-kbsearch="gap">试试知识缺口示例</button></div>
    <div class="panel-body kb-results">${results}${gap ? '' : `<p class="faint kb-meta">模型 <span class="mono">${s.model}</span> · 取前 ${s.k} 条 · 阈值 ${s.min}</p>`}</div></div>`;
}
function kbDocView(d) {
  const chunks = d.content.map(c => `<div class="chunk ${state.kbChunk === c.id ? 'target' : ''}"><div class="chunk-head"><span class="mono">${esc(c.path)}</span><span class="faint mono">行 ${c.lines}</span><span class="faint mono ml-auto">#${c.seq}</span></div><pre class="chunk-body">${esc(c.text)}</pre></div>`).join('');
  return `<div class="panel"><div class="panel-head"><h2>${esc(d.title)}</h2>${kbBadge(d.status)}${d.role !== 'viewer' ? badge(['warn', 'lock-key', d.role + '+ 可见']) : ''}<span class="ml-auto mono faint">${d.slug}</span></div>
    <div class="panel-body"><dl class="kv doc-meta"><dt>Slug</dt><dd class="mono">${d.slug}</dd><dt>类型</dt><dd>${KB_TYPE[d.type]}</dd><dt>版本</dt><dd class="mono">${d.version}</dd><dt>最低角色</dt><dd class="mono">${d.role}</dd><dt>来源</dt><dd class="mono">${d.source}</dd><dt>片段数</dt><dd class="mono">${d.chunks}</dd><dt>Embedding</dt><dd class="mono">${d.model}</dd><dt>内容哈希</dt><dd class="mono">${d.hash}…</dd><dt>更新时间</dt><dd>${d.updated}</dd></dl>
    <div class="kb-doc-actions"><button class="btn btn-sm" type="button" data-act="todo">${ic('pencil-simple')}更新正文</button><button class="btn btn-sm" type="button" data-act="todo">${ic('eye-slash')}下线（废弃）</button><button class="btn btn-sm btn-danger" type="button" data-act="todo">${ic('trash')}删除</button></div>
    <p class="sec-title" style="margin-top:16px">片段（${d.content.length}）</p><div class="kb-chunks">${chunks}</div></div></div>`;
}
function kbEvalView() {
  const e = EVAL_MOCK;
  const m = e.metrics;
  const cards = [['通过 / 总数', `${m.passed}/${m.total}`], ['hit@k', m.hit_at_k], ['recall@k', m.recall_at_k], ['full_hit', m.full_hit], ['gap_accuracy', m.gap_accuracy], ['leak_count', m.leak_count], ['denied_correct', m.denied_correct]]
    .map(([k, v]) => `<div class="metric-card"><span class="metric-label">${k}</span><span class="metric-value">${v}</span></div>`).join('');
  const rows = e.rows.map(r => `<div class="kb-eval-row"><span><span class="mono faint">${r.id}</span> ${esc(r.q)}</span><span class="mono">${r.who}</span><span>${r.actual}</span><span class="kb-eval-hits">${r.hits.map(h => `<span class="mono faint">${esc(h)}</span>`).join('') || '<span class="faint">—</span>'}</span><span>${r.ok ? badge(['success', 'check', '通过']) : badge(['error', 'x', '未通过'])}</span><span class="faint">${esc(r.why)}</span></div>`).join('');
  return `<div class="panel"><div class="panel-head"><h2>检索评估</h2><span class="faint">固定问题集 · 按身份检索 · 留档对比</span>
    <div class="ml-auto kb-eval-actions"><span class="chip">${ic('clock-counter-clockwise')}历史：${e.history[0]}</span><button class="btn btn-primary" type="button" data-act="todo">${ic('arrow-clockwise')}运行评估</button></div></div>
    <div class="panel-body"><div class="metric-grid">${cards}</div><p class="faint kb-meta">模型 <span class="mono">${e.model}</span> · k=${e.k} · 共 ${m.total} 题 · 通过 ${m.passed} 题</p>
    <div class="kb-eval-table"><div class="kb-eval-row kb-eval-head"><span>题目</span><span>身份</span><span>实际</span><span>命中证据</span><span>结果</span><span>原因</span></div>${rows}</div></div></div>`;
}
function knowledgeMain() {
  const d = DATA_KB.docs.find(x => x.id === state.kbDoc) || DATA_KB.docs[0];
  const tabs = [['search', '检索'], ['doc', '文档'], ['eval', '评估']].map(([k, l]) =>
    `<button class="tab ${state.kbTab === k ? 'on' : ''}" type="button" role="tab" aria-selected="${state.kbTab === k}" data-kbtab="${k}">${l}</button>`).join('');
  let body = '';
  if (state.kbTab === 'search') body = kbSearchView();
  else if (state.kbTab === 'doc') body = kbDocView(d);
  else body = kbEvalView();
  return `<div class="page"><div class="page-head"><div><h1>知识库</h1><p>${state.project} · 企业规范、数据字典与故障复盘；检索结果带引用编号，可定位到原文片段</p></div></div>
    <div style="margin-bottom:12px"><div class="tabs" role="tablist">${tabs}</div></div>${body}</div>`;
}

/* ===== SECTION: spec package pages ===== */
function stepCard(st) {
  const atts = st.attempts.map(a => `<div class="attempt"><div class="attempt-head"><span class="mono">第 ${a.n} 次尝试</span>${wfStepBadge(a.status)}${badge(a.gate.passed ? ['success', 'check', '门禁通过'] : ['error', 'x', '门禁未通过'])}<span class="faint mono ml-auto">${a.tokens}</span></div>
    <p class="sec-title">检索查询</p><p class="attempt-query mono">${esc(a.query)}</p>
    <p class="sec-title">证据引用</p><div class="cite-list">${a.evidence.map(citeHtml).join('')}</div>
    ${a.feedback ? `<p class="sec-title">本轮收到的反馈</p><pre class="diff">${esc(a.feedback)}</pre>` : ''}
    ${!a.gate.passed && a.gate.errors.length ? `<p class="sec-title">门禁错误</p><ul class="checks">${a.gate.errors.map(e => `<li><span class="mono">${e.loc.join('.') || '整体'}</span><span>${esc(e.msg)}</span></li>`).join('')}</ul>` : ''}
    ${a.outputHtml ? `<p class="sec-title">结构化输出</p><div class="attempt-output">${a.outputHtml}</div>` : ''}</div>`).join('');
  return `<div class="step-card"><div class="step-card-head">${ic('caret-right', 'open')}<span class="mono faint">${st.seq}</span><b>${WF_STEP_LABEL[st.key]}</b>${wfStepBadge(st.status)}<span class="faint" style="font-size:12.5px">尝试 ${st.attempts.length} 次</span></div><div class="step-card-body">${atts}</div></div>`;
}
function specsSide() {
  const all = DATA_SPECS;
  const n = k => k === 'all' ? all.length : all.filter(s => s.status === k).length;
  const items = [['all', '全部'], ['draft', '草稿'], ['confirmed', '已确认'], ['superseded', '已作废']].map(([k, l]) =>
    `<button class="side-item ${state.specFilter === k ? 'on' : ''}" type="button" data-specfilter="${k}"><span class="lbl">${l}</span><span class="mono faint ml-auto">${n(k)}</span></button>`).join('');
  return `<div class="side-head"><h2>规格包</h2></div>${items}<p class="side-note">在需求详情页发起规格工作流，通过门禁后在这里生成草稿版本。</p>`;
}
function specList() {
  const all = DATA_SPECS.filter(s => state.specFilter === 'all' || s.status === state.specFilter);
  const tabs = [['all', '全部'], ['draft', '草稿'], ['confirmed', '已确认'], ['superseded', '已作废']].map(([k, l]) =>
    `<button class="tab ${state.specFilter === k ? 'on' : ''}" type="button" data-specfilter="${k}">${l}<span class="n">${k === 'all' ? DATA_SPECS.length : DATA_SPECS.filter(s => s.status === k).length}</span></button>`).join('');
  const rows = all.map(s => `<a class="row row--specs" href="#/specs/${s.id}"><span class="mono faint">v${s.version}</span><span class="t1">${esc(s.title)}</span><span class="mono faint">${s.req}</span>${specBadge(s.status)}<span class="t2">${s.confirmer ? '确认人 ' + s.confirmer : '创建人 ' + s.creator}</span><span class="faint" style="font-size:12.5px">${s.created}</span></a>`).join('');
  return `<div class="page"><div class="page-head"><div><h1>规格包</h1><p>${state.project} · 分析 → 设计 → 评审 生成的版本化规格；maintainer 确认后锁定</p></div></div>
    <div class="panel"><div class="panel-head" style="padding:10px 12px"><div class="tabs">${tabs}</div></div>
    <div class="rows">${rows || `<div class="empty"><div class="big">${ic('tray')}</div><h2>这里还没有规格包</h2><p>到需求详情页发起一次规格工作流</p></div>`}</div><div class="panel-foot">共 ${all.length} 个规格包</div></div></div>`;
}
function specDetail(id) {
  const s = DATA_SPECS.find(x => x.id === id || x.id === 'spec_' + id) || DATA_SPECS[0];
  const canConfirm = canSee('maintainer');
  const steps = (DATA_WF[s.run] || []).map(stepCard).join('');
  const issues = s.review.issues.map(it => `<li>${badge(it.severity === 'blocker' ? ['error', 'x', 'blocker'] : ['warn', 'warning', it.severity])} <span><b>${esc(it.area)}</b>：${esc(it.description)}（建议：${esc(it.suggestion)}）<span class="mono faint"> 证据 ${it.refs.join('、')}</span></span></li>`).join('');
  const foot = s.status === 'draft'
    ? `<div class="panel spec-confirm"><div class="panel-body spec-confirm-body"><div><b>确认并锁定</b><p class="faint" style="margin:4px 0 0;font-size:12.5px">${canConfirm ? '确认后规格包锁定，内容与哈希不可再改；同需求的旧版本会作废。' : '需要 maintainer 及以上角色'}</p></div>
        <button class="btn btn-primary ml-auto" type="button" ${canConfirm ? 'data-confirmspec="' + s.id + '"' : 'disabled'}>${ic('seal-check')}确认并锁定</button></div></div>`
    : s.status === 'confirmed'
      ? `<div class="panel spec-confirm"><div class="panel-body spec-confirm-body"><span class="muted">${ic('seal-check')} 已由 ${s.confirmer} 于 ${s.confirmedAt} 确认并锁定</span></div></div>`
      : `<div class="panel spec-confirm"><div class="panel-body spec-confirm-body"><span class="muted">${ic('lock-simple')} 已作废：同一需求有更新的已确认版本</span></div></div>`;
  return `<div class="page"><div class="page-head spec-head"><div><div class="spec-crumb-line"><span class="mono faint">${s.req}</span><h1>规格包 v${s.version}</h1>${specBadge(s.status)}</div><p>${esc(s.title)}</p></div>
    <div class="actions"><a class="btn btn-sm" href="#/requirements/${s.req}">查看需求</a><a class="btn btn-sm" href="#/runs/${s.run}">工作流运行 ${s.run}</a></div></div>
    <dl class="kv doc-meta spec-meta"><dt>内容哈希</dt><dd class="mono" style="word-break:break-all">${s.hash}</dd><dt>工作流运行</dt><dd><a class="mono" href="#/runs/${s.run}" style="color:var(--accent)">${s.run}</a><span class="faint mono"> · trace ${s.trace.slice(0, 8)}…</span></dd><dt>创建</dt><dd>${s.creator} · ${s.created}</dd><dt>确认</dt><dd>${s.confirmer ? s.confirmer + ' · ' + s.confirmedAt : '尚未确认'}</dd></dl>
    <div class="spec-body ${s.status === 'superseded' ? 'is-superseded' : ''}">
      <div class="panel"><div class="panel-head"><h2>工作流步骤</h2><span class="faint" style="font-size:12.5px">分析 → 设计 → 评审；每次尝试都保留查询、证据与门禁结果</span></div><div class="panel-body timeline">${steps}</div></div>
      <div class="panel"><div class="panel-head"><h2>规格包</h2><span class="mono faint">v${s.version}</span></div><div class="panel-body">
        <p class="sec-title">用户故事</p><p style="margin:0 0 14px">${esc(s.story)}</p>
        <p class="sec-title">验收标准</p><ul class="checks">${s.ac.map((a, i) => `<li><span class="mono">AC${i + 1}</span><span>${esc(a)}</span></li>`).join('')}</ul>
        <p class="sec-title">接口契约</p>${contractHtml(s.contract)}
        <p class="sec-title" style="margin-top:14px">任务列表</p><ul class="checks">${s.tasks.map((t, i) => `<li><span class="mono">T${i + 1}</span><span>${esc(t)}</span></li>`).join('')}</ul>
        <p class="sec-title">评审意见</p><p style="margin:0 0 8px">${badge(['success', 'check', s.review.verdict])} <span class="muted" style="margin-left:8px">${esc(s.review.summary)}</span></p><ul class="checks">${issues}</ul>
        <p class="sec-title">依据引用</p><div class="cite-list">${s.citations.map(citeHtml).join('')}</div>
      </div></div>
    </div>${foot}</div>`;
}
function specPanel(r) {
  const list = DATA_SPECS.filter(s => s.req === r.id).sort((a, b) => b.version - a.version);
  const latest = list[0];
  const running = state.specRunning === r.id;
  const body = latest
    ? `<dl class="kv"><dt>最新版本</dt><dd><a class="mono" href="#/specs/${latest.id}" style="color:var(--accent)">v${latest.version}</a><span class="faint"> · ${latest.status === 'confirmed' ? '已确认并锁定' : latest.status === 'superseded' ? '已作废' : '等待确认'}</span></dd>
        <dt>确认人</dt><dd>${latest.confirmer || '—'}</dd><dt>内容哈希</dt><dd class="mono">${latest.hash.slice(0, 16)}…</dd></dl>`
    : `<p class="faint" style="margin:0;font-size:13px">还没有规格包。发起规格工作流后，分析、设计、评审三步依次通过门禁，生成草稿版本。</p>`;
  return `<div class="panel"><div class="panel-head"><h2>规格包</h2>${latest ? specBadge(latest.status) : ''}<span class="ml-auto faint" style="font-size:12.5px">共 ${list.length} 个版本</span></div>
    <div class="panel-body">${body}${running ? '<p class="faint" style="margin:10px 0 0;font-size:12.5px">规格工作流进行中…</p>' : ''}</div>
    <div class="run-foot"><button class="btn btn-primary" type="button" data-startspec="${r.id}" ${running ? 'disabled' : ''}>${ic('scroll')}${running ? '规格工作流进行中' : '发起规格工作流'}</button></div></div>`;
}

/* ===== SECTION: workflow run view + artifact drawer ===== */
function artifactBody(r) {
  if (r.kind === 'workflow') {
    const s = DATA_SPECS.find(x => x.id === r.spec);
    return s ? `<dl class="kv"><dt>规格包版本</dt><dd class="mono">v${s.version}</dd><dt>内容哈希</dt><dd class="mono" style="word-break:break-all">${s.hash}</dd><dt>状态</dt><dd>${specBadge(s.status)}</dd></dl><a class="btn btn-sm btn-primary" style="width:fit-content" href="#/specs/${s.id}">${ic('arrow-square-out')}打开规格包</a>` : '<p class="faint">还没有产物</p>';
  }
  if (r.kind === 'code') {
    return `<p style="margin:0">已修改 orders/refund.py：补金额上限校验。</p><pre class="diff">-    if amount &lt;= 0:\n+    if amount &lt;= 0 or amount &gt; order.paid - order.refunded:\n+        raise RefundError("REFUND_AMOUNT_EXCEEDED", status=422)</pre>`;
  }
  return `<pre class="diff">${esc(JSON.stringify({ reply: '退款超额返回 422 和 REFUND_AMOUNT_EXCEEDED [1]。' }, null, 2))}</pre>`;
}
function openArtifactDrawer(id) {
  const r = findRun(id);
  if (!r) return;
  openDrawer(`<div class="panel-head"><h2>产物</h2><button class="btn btn-ghost btn-icon ml-auto" type="button" aria-label="关闭" data-close-drawer>${ic('x')}</button></div><div class="panel-body" style="display:flex;flex-direction:column;gap:10px">${artifactBody(r)}</div>`);
}

/* ===== SECTION: routing + events ===== */
function specsMain(id) { return id ? specDetail(id) : specList(); }
PAGES.knowledge = { title: '知识库', main: guard(knowledgeMain), side: guard(knowledgeSide), crumbs: () => ['知识库'] };
PAGES.specs = { title: '规格', main: guard(specsMain), side: guard(specsSide), crumbs: id => id ? ['规格', '规格包'] : ['规格'] };

document.addEventListener('click', e => {
  const kbtab = e.target.closest('[data-kbtab]');
  if (kbtab) { state.kbTab = kbtab.dataset.kbtab; state.kbChunk = null; render(); return; }
  const kbdoc = e.target.closest('[data-kbdoc]');
  if (kbdoc) { state.kbDoc = kbdoc.dataset.kbdoc; state.kbTab = 'doc'; state.kbChunk = null; render(); return; }
  const kbsearch = e.target.closest('[data-kbsearch]');
  if (kbsearch) { state.kbSearch = kbsearch.dataset.kbsearch; state.kbTab = 'search'; render(); return; }
  const kbopen = e.target.closest('[data-kbopen]');
  if (kbopen) { state.kbDoc = kbopen.dataset.kbopen; state.kbChunk = kbopen.dataset.kbchunk; state.kbTab = 'doc'; render(); return; }
  const sf = e.target.closest('[data-specfilter]');
  if (sf) { state.specFilter = sf.dataset.specfilter; render(); return; }
  const start = e.target.closest('[data-startspec]');
  if (start) { state.specRunning = start.dataset.startspec; render(); toast('规格工作流已发起：分析 → 设计 → 评审'); return; }
  const conf = e.target.closest('[data-confirmspec]');
  if (conf) {
    const s = DATA_SPECS.find(x => x.id === conf.dataset.confirmspec);
    if (s) { s.status = 'confirmed'; s.confirmer = USERS[state.user].name; s.confirmedAt = '刚刚'; render(); toast('规格包已锁定'); }
    return;
  }
  const art = e.target.closest('[data-artifact]');
  if (art) { openArtifactDrawer(art.dataset.artifact); return; }
});

applyTheme();
render();
