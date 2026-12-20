/* ShipCycle v1 prototype: static mock, no backend */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ic = (n, cls = '') => `<i class="ph ph-${n} ${cls}" aria-hidden="true"></i>`;

/* ===== SECTION: mock data ===== */
const USERS = {
  henry: { id: 'usr_henry', name: 'Henry', initial: 'H', role: 'owner', label: 'PAY · owner' },
  daniel: { id: 'usr_daniel', name: 'Daniel', initial: 'D', role: 'developer', label: 'PAY · developer' },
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
      raw: '退款不能超过原订单金额', runs: ['PAY-R-9', 'PAY-R-7'],
      clar: { run: 'PAY-R-9',
        story: '作为客服，我希望发起退款时系统自动校验金额不超过原订单实付，以免超额退款造成资损。',
        ac: ['退款金额 ≤ 原订单实付金额减去已退款金额', '超限时返回 422，错误码 REFUND_AMOUNT_EXCEEDED', '部分退款可多次发起，累计不超过实付'],
        tasks: ['新增 validate_refund_amount 校验函数', '补充超限与累计退款的单元测试', '更新退款接口错误码文档'] } },
    { id: 'PAY-11', title: '支付回调幂等处理', status: 'active', assignee: 'Henry', creator: 'Henry', ago: '1 天前', raw: '同一笔回调重复到达时不能重复入账', runs: ['PAY-R-6'] },
    { id: 'PAY-10', title: '对账文件支持按商户拆分', status: 'clarified', assignee: 'Oliver', creator: 'Henry', ago: '2 天前', raw: '对账文件太大，按商户拆开', runs: ['PAY-R-5'] },
    { id: 'PAY-9', title: '退款单号改为雪花算法', status: 'done', assignee: 'Daniel', creator: 'Oliver', ago: '5 天前', raw: '退款单号偶发重复', runs: [] },
  ],
  runs: [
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
    ['v1.0', '框架搭建', '项目 / 需求 / 运行、最小 Harness、交付循环状态机、研发助理', 'now'],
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
const KIND = { code: ['code', '代码任务'], clarify: ['magic-wand', '澄清'], chat: ['chat-circle-dots', '对话'] };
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
      <p class="sec-title" style="margin-top:16px">关联运行</p>${runs}</div>${clarPanel(r, acc)}</div></div>`;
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
  const [page, id] = h.split('/');
  return { page: PAGES[page] ? page : 'assistant', id: id ? decodeURIComponent(id) : null };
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
  const { page, id } = parse();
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

applyTheme();
render();
