/* ShipCycle W5 质量保障原型 Min 版
 * 核心链路：Harness 生成草案 → 确认写入工作区 → 门禁（仅 R3 覆盖检查）→ 批准/打回
 * R1 测试执行 / R2 扫描告警标记「未接入，第二期」；无回灌修复循环。
 * 其余交互模式与原版原型一致：身份切换、项目切换、深色模式、响应式。 */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ph = name => `<svg class="ph ph-${name}" viewBox="0 0 256 256" width="1em" height="1em" fill="currentColor" aria-hidden="true">${QualityIcons[name]}</svg>`;
  const agoText = m => (m < 1 ? '刚刚' : m < 60 ? `${m} 分钟前` : m < 1440 ? `${Math.floor(m / 60)} 小时前` : `${Math.floor(m / 1440)} 天前`);

  /* ───────── 身份、项目与权限 ───────── */
  const USERS = {
    henry:  { login: 'henry',  name: 'Henry',  initial: 'H' },
    oliver: { login: 'oliver', name: 'Oliver', initial: 'O' },
    daniel: { login: 'daniel', name: 'Daniel', initial: 'D' },
    guest:  { login: 'guest',  name: 'Guest',  initial: 'G' },
  };
  const ROLES = ['viewer', 'developer', 'maintainer', 'owner'];
  const PROJECTS = [
    { key: 'PAY',  name: '支付中心', color: '#0E7C74', roles: { henry: 'owner', oliver: 'maintainer', daniel: 'developer' } },
    { key: 'MALL', name: '商城',    color: '#2F6FD6', roles: { henry: 'owner', oliver: 'maintainer' } },
    { key: 'LOG',  name: '物流',    color: '#8A5A12', roles: { henry: 'owner', daniel: 'developer' } },
  ];
  const roleOf = key => PROJECTS.find(p => p.key === key)?.roles[S.user] || null;
  const rank   = r => (r ? ROLES.indexOf(r) : -1);
  const can    = minRole => rank(roleOf(S.project)) >= rank(minRole || 'viewer');

  /* ───────── 术语 ───────── */
  const CATS     = ['正常', '边界', '异常', '状态转换'];
  const CAT_ICON = { 正常: 'check-circle', 边界: 'arrows-out-line-horizontal', 异常: 'warning', 状态转换: 'flow-arrow' };
  const SRC      = { spec: '规格', code: '代码', incident: '历史缺陷' };
  const KIND     = { unit: '单元', api: '接口', regression: '回归' };
  const VERDICT  = {
    pass:  { label: '通过', tone: 'success', icon: 'shield-check' },
    block: { label: '阻断', tone: 'error',   icon: 'prohibit' },
  };
  const GATE_STATE = {
    blocked:         { label: '待修复', tone: 'error',   icon: 'warning-circle' },
    awaiting_review: { label: '待批准', tone: 'accent',  icon: 'seal-check' },
    approved:        { label: '已批准', tone: 'success', icon: 'check-circle' },
    rejected:        { label: '已打回', tone: 'warn', icon: 'arrow-counter-clockwise' },
  };

  /* ───────── 数据：需求与草案 ───────── */
  const ac = (i, cat, title, given, when, then) => ({ i, cat, title, given, when, then });
  const tc = (id, title, cat, acI, source, kind, given, when, then, refs) =>
    ({ id, title, cat, ac: acI, source, kind, given, when, then, refs });

  const REQS = [
    {
      num: 'PAY-09', project: 'PAY', title: '退款接口返回错误码统一', owner: 'daniel',
      spec: { version: 2 },
      acs: [
        ac(1,'正常','部分退款成功','可退余额为 1000','退款 300','返回 200 并扣减可退余额'),
        ac(2,'边界','全额退款成功','可退余额为 1000','退款 1000','返回 200 且订单标记为全额退款'),
        ac(3,'异常','退款金额超过可退余额','可退余额为 1000','退款 1500','返回 422 与 REFUND_AMOUNT_EXCEEDED'),
        ac(4,'异常','退款金额不是正数','可退余额为 1000','退款 0 或负数','返回 422 与 REFUND_AMOUNT_INVALID'),
        ac(5,'异常','幂等键重复','同一 Idempotency-Key 已成功退款','再次提交相同请求','返回首次结果且不重复扣减'),
        ac(6,'异常','已关闭订单退款','订单已全额退款或已关闭','发起退款','返回 409 与 REFUND_ORDER_CLOSED'),
      ],
      evidence: [
        { ref:1, kind:'规格',  title:'规格包 PAY-09 v2',                    loc:'验收标准 AC1–AC6 · 契约错误码表' },
        { ref:2, kind:'知识库', title:'《故障复盘：2026-09 重复退款》v1.0', loc:'根因 · 修复措施 · 经验教训' },
        { ref:3, kind:'代码',  title:'orders/refund.py',                     loc:'退款主流程与可退余额校验' },
        { ref:4, kind:'代码',  title:'tests/test_refund.py',                 loc:'已有 2 条用例' },
      ],
      draft: {
        status: 'confirmed', basedOn: 2, confirmedBy: 'Oliver', confirmedMin: 320,
        cases: [
          tc('TC-01','部分退款成功','正常',1,'spec','unit','可退余额为 1000 的已支付订单','退款 300','返回 200，可退余额变为 700',[1,3]),
          tc('TC-02','全额退款成功','边界',2,'spec','unit','可退余额为 1000 的已支付订单','退款 1000','返回 200，订单状态为全额退款，可退余额为 0',[1,3]),
          tc('TC-03','退款金额超过可退余额','异常',3,'spec','unit','可退余额为 1000 的已支付订单','退款 1500','抛出 REFUND_AMOUNT_EXCEEDED，余额不变',[1,3]),
          tc('TC-04','退款金额为零或负数','异常',4,'spec','unit','可退余额为 1000 的已支付订单','退款 0，再退款 -50','两次都抛出 REFUND_AMOUNT_INVALID',[1,4]),
          tc('TC-05','相同幂等键重复提交不重复扣减','状态转换',5,'incident','regression','同一 Idempotency-Key 已成功退款 300','再次提交相同请求','返回首次结果，退款执行次数仍为 1',[1,2]),
          tc('TC-06','幂等键不同但退单号相同','状态转换',5,'incident','regression','退单号已存在成功记录','换一个新的 Idempotency-Key 提交','按重复退单拦截，不生成第二条退单',[2,3]),
          tc('TC-07','已全额退款订单再次退款','状态转换',6,'code','api','订单已全额退款','发起退款 100','返回 409 与 REFUND_ORDER_CLOSED，状态不迁移',[1,3]),
          tc('TC-08','退款接口错误码与契约一致','异常',3,'spec','api','契约错误码表已确认','触发每一种失败场景','响应错误码都在契约表内，没有未声明的错误码',[1,4]),
        ],
      },
    },
    {
      num: 'PAY-12', project: 'PAY', title: '商户结算周期配置', owner: 'daniel',
      spec: { version: 2 },
      acs: [
        ac(1,'正常','到期自动发起结算','商户结算周期为 T+1','到达结算日','自动生成结算单'),
        ac(2,'边界','节假日顺延','结算日恰逢节假日','到达结算日','顺延到下一工作日发起'),
        ac(3,'异常','非法周期值','提交的周期不在 T+1 / T+7 之内','保存配置','返回 422 与 SETTLEMENT_CYCLE_INVALID'),
        ac(4,'异常','越权修改','操作者不是 maintainer','修改结算周期','返回 403'),
        ac(5,'异常','商户不存在','商户号不存在','修改结算周期','返回 404 与 MERCHANT_NOT_FOUND'),
      ],
      evidence: [
        { ref:1, kind:'规格',  title:'规格包 PAY-12 v2', loc:'验收标准 AC1–AC5 · 契约错误码表' },
        { ref:2, kind:'知识库', title:'《结算与对账规范》v1.2', loc:'结算日与节假日口径' },
        { ref:3, kind:'代码',  title:'pay/settlement_config.py', loc:'配置校验与保存' },
      ],
      draft: {
        status: 'draft', basedOn: 2,
        cases: [
          tc('TC-01','T+1 到期自动发起结算','正常',1,'spec','unit','商户结算周期为 T+1','到达结算日 00:00','生成一张结算单，金额等于当日可结算总额',[1,2]),
          tc('TC-02','结算日恰逢节假日顺延','边界',2,'spec','unit','结算日为法定节假日','到达结算日','不生成结算单，下一工作日生成',[1,2]),
          tc('TC-03','非法周期值被拒','异常',3,'spec','api','周期值为 T+3','保存配置','返回 422 与 SETTLEMENT_CYCLE_INVALID，配置不变',[1,3]),
          tc('TC-04','非 maintainer 修改被拒','异常',4,'spec','api','操作者为 developer','修改结算周期','返回 403，配置不变',[1,3]),
        ],
      },
      regen: [
        tc('TC-01','T+1 到期自动发起结算','正常',1,'spec','unit','商户结算周期为 T+1','到达结算日 00:00','生成一张结算单，金额等于当日可结算总额',[1,2]),
        tc('TC-02','结算日恰逢节假日顺延','边界',2,'spec','unit','结算日为法定节假日','到达结算日','不生成结算单，下一工作日生成',[1,2]),
        tc('TC-03','非法周期值被拒','异常',3,'spec','api','周期值为 T+3','保存配置','返回 422 与 SETTLEMENT_CYCLE_INVALID，配置不变',[1,3]),
        tc('TC-04','非 maintainer 修改被拒','异常',4,'spec','api','操作者为 developer','修改结算周期','返回 403，配置不变',[1,3]),
        tc('TC-05','商户不存在','异常',5,'spec','api','商户号 M-9999 不存在','修改结算周期','返回 404 与 MERCHANT_NOT_FOUND',[1,3]),
        tc('TC-06','结算单已发起后修改周期不重发','状态转换',1,'code','regression','本周期结算单已生成','在同一周期内修改周期值','不重新生成本周期结算单，下一周期按新配置执行',[2,3]),
      ],
    },
    {
      num: 'PAY-07', project: 'PAY', title: '交易流水分页查询优化', owner: 'oliver',
      spec: { version: 2 },
      acs: [
        ac(1,'正常','分页返回指定页','流水共 100 页','查询第 3 页','返回第 3 页的 20 条记录'),
        ac(2,'边界','首页与末页','流水共 100 页','查询第 1 页与第 100 页','都返回满 20 条，无越界'),
        ac(3,'异常','页码超过总页数','流水共 100 页','查询第 101 页','返回空列表与 200'),
        ac(4,'异常','深翻页 offset 超过上限','offset 超过 10000','查询该页','返回 400 与 PAGE_OFFSET_EXCEEDED'),
      ],
      evidence: [
        { ref:1, kind:'规格', title:'规格包 PAY-07 v2', loc:'验收标准 AC1–AC4（AC4 为 v2 新增）' },
        { ref:2, kind:'代码', title:'pay/txn_query.py',  loc:'游标分页实现' },
      ],
      draft: {
        status: 'confirmed', basedOn: 1, confirmedBy: 'Henry', confirmedMin: 2600,
        cases: [
          tc('TC-01','分页返回指定页','正常',1,'spec','api','流水共 100 页','查询第 3 页','返回第 3 页的 20 条记录',[1,2]),
          tc('TC-02','首页与末页',   '边界',2,'spec','api','流水共 100 页','查询第 1 页与第 100 页','都返回满 20 条，无越界',[1,2]),
          tc('TC-03','页码超过总页数','异常',3,'spec','api','流水共 100 页','查询第 101 页','返回空列表与 200',[1,2]),
        ],
      },
      regen: [
        tc('TC-01','分页返回指定页','正常',1,'spec','api','流水共 100 页','查询第 3 页','返回第 3 页的 20 条记录',[1,2]),
        tc('TC-02','首页与末页',   '边界',2,'spec','api','流水共 100 页','查询第 1 页与第 100 页','都返回满 20 条，无越界',[1,2]),
        tc('TC-03','页码超过总页数','异常',3,'spec','api','流水共 100 页','查询第 101 页','返回空列表与 200',[1,2]),
        tc('TC-04','深翻页 offset 超过上限','异常',4,'spec','api','offset 为 20000','查询该页','返回 400 与 PAGE_OFFSET_EXCEEDED',[1,2]),
        tc('TC-05','翻页过程中插入新流水','状态转换',1,'code','regression','第 3 页已返回','插入 5 条新流水后查询第 4 页','不出现第 3 页已返回过的记录',[2]),
      ],
    },
    {
      num: 'PAY-05', project: 'PAY', title: '退款成功后回写可退余额', owner: 'daniel',
      spec: { version: 1 },
      acs: [
        ac(1,'正常','退款成功回写余额','订单实付 1000','退款 300 成功','可退余额回写为 700'),
        ac(2,'边界','多次部分退款累计','订单实付 1000','连续退款 300、400、301','第三次被拒，累计不超过实付'),
        ac(3,'异常','重复退款不重复回写','同一退单已回写','重复收到退款成功通知','余额只回写一次'),
      ],
      evidence: [
        { ref:1, kind:'规格',  title:'规格包 PAY-05 v1', loc:'验收标准 AC1–AC3' },
        { ref:2, kind:'知识库', title:'《故障复盘：2026-09 重复退款》v1.0', loc:'根因 · 修复措施' },
        { ref:3, kind:'代码',  title:'orders/refund.py', loc:'余额回写' },
      ],
      draft: {
        status: 'confirmed', basedOn: 1, confirmedBy: 'Oliver', confirmedMin: 4200,
        cases: [
          tc('TC-01','退款成功回写余额','正常',1,'spec','unit','订单实付 1000','退款 300 成功','可退余额回写为 700',[1,3]),
          tc('TC-02','多次部分退款累计不超过实付','边界',2,'spec','unit','订单实付 1000','连续退款 300、400、301','前两次成功，第三次抛出 REFUND_AMOUNT_EXCEEDED',[1,3]),
          tc('TC-03','重复通知不重复回写','异常',3,'spec','unit','同一退单已回写','重复收到退款成功通知','余额只回写一次',[1,3]),
          tc('TC-04','余额回写后再次退款按新余额校验','状态转换',3,'incident','regression','余额已回写为 700','再次退款 800','抛出 REFUND_AMOUNT_EXCEEDED，余额仍为 700',[2,3]),
        ],
      },
    },
    {
      num: 'MALL-05', project: 'MALL', title: '优惠券与会员价叠加', owner: 'henry',
      spec: { version: 1 },
      acs: [
        ac(1,'正常','会员价叠加优惠券','商品已设会员价','结算时使用满减券','按会员价再减券面额'),
        ac(2,'边界','优惠后金额不为负','会员价低于券面额','结算时使用满减券','实付为 0，不出现负数'),
        ac(3,'异常','过期优惠券不可用','优惠券已过期','结算时选择该券','返回 422 与 COUPON_EXPIRED'),
      ],
      evidence: [
        { ref:1, kind:'规格',  title:'规格包 MALL-05 v1', loc:'验收标准 AC1–AC3' },
        { ref:2, kind:'知识库', title:'《优惠券核销规范》v1.0', loc:'核销与回退' },
        { ref:3, kind:'代码',  title:'mall/pricing.py',  loc:'价格计算' },
      ],
      draft: { status: 'none', basedOn: 0, cases: [] },
      regen: [
        tc('TC-01','会员价叠加满减券','正常',1,'spec','unit','商品会员价 80','使用满减券减 10','实付 70',[1,3]),
        tc('TC-02','优惠后金额不为负','边界',2,'spec','unit','商品会员价 5，券面额 10','使用该券','实付 0，不出现负数',[1,3]),
        tc('TC-03','过期优惠券不可用','异常',3,'spec','api','优惠券已过期','结算时选择该券','返回 422 与 COUPON_EXPIRED',[1,3]),
        tc('TC-04','已核销优惠券不可重复使用','状态转换',3,'incident','regression','优惠券已核销','再次用该券下单','返回 422，券状态不迁移',[2,3]),
      ],
    },
  ];

  /* ───────── 数据：质量门禁（Min 版：无 tests[]/findings[]，R3 为唯一活跃规则）───────── */
  const GATES = [
    {
      id: 'PAY-09-G1', req: 'PAY-09', cycle: 1, state: 'awaiting_review',
      decidedMin: 14, decidedBy: '系统 · 规则集 v1（Min）', note: '',
    },
    {
      id: 'PAY-12-G1', req: 'PAY-12', cycle: 1, state: 'blocked',
      basedOn: 1, confirmedBy: 'Oliver', sourceACs: [1, 2, 3, 4],
      decidedMin: 95, decidedBy: '系统 · 规则集 v1（Min）',
      note: '草案基于规格包 v1，AC5（商户不存在）为 v2 新增，当前用例集未覆盖。',
    },
    {
      id: 'PAY-07-G1', req: 'PAY-07', cycle: 1, state: 'approved',
      specVersion: 1, checkedACs: [1, 2, 3],
      decidedMin: 1480, decidedBy: '系统 · 规则集 v1（Min）', note: '',
      approvedBy: 'Oliver', approvedMin: 1450,
    },
  ];

  const E = QualityEngine;
  const badge = s => `<span class="badge" data-tone="${s.tone}">${ph(s.icon)}${esc(s.label)}</span>`;
  const helpers = {ph, esc, badge, can, agoText, VERDICT, GATE_STATE, CATS, SRC, KIND};
  const titles = {tests:'测试草案', gates:'质量门禁', requirements:'需求看板'};
  const glyphs = {tests:'test-tube', gates:'shield-check', requirements:'columns'};
  const S = {project:'PAY', user:'oliver', collapsed:false, page:'tests', id:'', filter:'all'};
  const modal = $('#modal');
  let db, data, busy = false;
  const fresh = () => E.createState(REQS,GATES);
  const reqOf = num => data.reqs.find(r => r.num === num);
  const gateOf = id => data.gates.find(g => g.id === id);
  const historyOf = req => data.gates.filter(g => g.req === req.num);
  const current = () => reqOf(S.page === 'gates' ? gateOf(S.id)?.req : S.id);
  const projectReqs = () => data.reqs.filter(r => r.project === S.project && can('viewer'));
  const projectGates = () => data.gates.filter(g => reqOf(g.req).project === S.project && can('viewer'));
  const editable = req => req?.draft.status === 'draft' && can('developer');
  const me = () => USERS[S.user].name;
  const isDark = () => document.documentElement.dataset.theme === 'dark';
  const btn = (act, label, icon, variant='', attr='') => `<button type="button" class="btn keep-label ${variant}" data-action="${act}" ${attr}>${icon ? ph(icon) : ''}${label}</button>`;
  const iconBtn = (act,label,icon,attr='') => `<button type="button" class="icon-btn" data-action="${act}" title="${label}" aria-label="${label}" ${attr}>${ph(icon)}</button>`;
  const link = (to,label,icon='caret-right',variant='') => `<a class="btn keep-label ${variant}" href="#/${to}">${label}${ph(icon)}</a>`;
  const empty = (title,desc,icon='tray') => `<div class="empty"><span class="big">${ph(icon)}</span><h3>${esc(title)}</h3><p>${esc(desc)}</p></div>`;
  const panel = (title, body, extra='') => `<section class="panel"><div class="panel-head"><h2>${title}</h2>${extra}</div><div class="panel-body">${body}</div></section>`;
  const heading = (title,desc,actions='') => `<div class="pagehead"><div><h1>${title}</h1><p>${desc}</p></div><div class="actions">${actions}</div></div>`;
  const STATES = {
    none:{label:'待生成',icon:'circle-dashed',tone:'neutral'},
    stale:{label:'规格已更新',icon:'arrow-clockwise',tone:'warn'},
    fail:{label:'待补齐',icon:'warning-circle',tone:'error'},
    draft:{label:'待确认',icon:'seal-check',tone:'accent'},
    confirmed:{label:'已确认',icon:'check-circle',tone:'success'},
    handoff:{label:'转人工',icon:'user-circle',tone:'error'},
  };
  function status(req) {
    const d = req.draft;
    if (d.status === 'none') return 'none';
    if (d.basedOn !== req.spec.version) return 'stale';
    if (d.status === 'confirmed') return 'confirmed';
    if (E.validate(req).passed) return 'draft';
    return req.run?.state === 'handed_off' ? 'handoff' : 'fail';
  }
  function shell() {
    const u = USERS[S.user], role = roleOf(S.project) || '非成员';
    const projects = PROJECTS.filter(p => p.roles[S.user]);
    const pages = Object.keys(titles);
    const count = {tests:projectReqs().filter(r=>status(r)!=='confirmed').length,
      gates:projectGates().filter(g=>g.state==='awaiting_review').length};
    const nav = key => `<a href="#/${key}" title="${titles[key]}" aria-label="${titles[key]}" class="nav-item ${key===S.page?'active':''}" ${key===S.page?'aria-current="page"':''}>
      ${ph(glyphs[key])}<span class="lbl">${titles[key]}</span>${count[key]?`<span class="nav-count">${count[key]}</span>`:''}</a>`;
    $('#app').classList.toggle('collapsed', S.collapsed);
    $('#nav').innerHTML = `<a class="brand" href="#/tests" aria-label="ShipCycle 首页"><span class="brand-mark">${ph('arrows-clockwise')}</span><span class="brand-name">ShipCycle<small>交付工作台</small></span></a>
      <div class="nav-group"><p class="nav-label">工作</p>${nav('requirements')}</div>
      <div class="nav-group"><p class="nav-label">质量保障</p>${nav('tests')}${nav('gates')}</div>
      <div class="nav-group"><p class="nav-label">项目</p>${projects.map(p=>`<button class="nav-item ${S.project===p.key?'active':''}" data-action="project" data-id="${p.key}" title="${p.key} ${p.name}" aria-label="${p.name}"><span class="nav-dot" style="--dot:${p.color}"></span><span class="lbl">${p.name}</span><span class="role mono">${p.key}</span></button>`).join('')}</div>
      <div class="nav-spacer"></div><div class="nav-group nav-foot">
      <button class="nav-item" data-action="reset" title="重置演示" aria-label="重置演示">${ph('arrow-counter-clockwise')}<span class="lbl">重置演示</span></button>
      <button class="nav-item" data-action="theme" title="切换主题" aria-label="切换主题">${ph(isDark()?'sun':'moon')}<span class="lbl">${isDark()?'浅色':'深色'}主题</span></button></div>`;
    $('#topbar').innerHTML = `${iconBtn('collapse', S.collapsed?'展开侧栏':'收起侧栏','sidebar-simple','id="collapseBtn"')}
      <nav class="crumbs" aria-label="面包屑"><button data-action="projects" class="project-menu">${S.project}${ph('caret-down')}</button>${ph('caret-right')}
        ${S.id?`<a href="#/${S.page}">${titles[S.page]}</a>${ph('caret-right')}<b>${esc(S.id)}</b>`:`<b>${titles[S.page]}</b>`}</nav>
      <div class="top-right"><button class="demo-label" data-action="demo">${ph('flask')}演示模式</button>
      <button class="idbtn" data-action="user" aria-label="切换身份，当前 ${u.name}"><span class="avatar">${u.initial}</span><span class="who">${u.name}</span><small class="who">${role}</small>${ph('caret-down')}</button></div>`;
    $('#tabbar').innerHTML = pages.map(k=>`<a href="#/${k}" class="${k===S.page?'active':''}">${ph(glyphs[k])}${titles[k]}</a>`).join('')+`<button data-action="demo">${ph('dots-three')}更多</button>`;
  }
  const cover = (n,total) => `<span class="cov ${n<total?'part':''}"><span class="track"><span class="fill" style="width:${n*100/total}%"></span></span>${n}/${total}</span>`;
  function listPage() {
    const gates = S.page==='gates', board = S.page==='requirements';
    const all = gates?projectGates():projectReqs();
    const group = item => gates?item.state:({none:'todo',stale:'todo',handoff:'fail'}[status(item)]||status(item));
    const filters = gates?{awaiting_review:'待批准',blocked:'阻断',approved:'已批准',rejected:'已打回'}:{todo:'待生成',fail:'待补齐',draft:'待确认',confirmed:'已确认'};
    const rows = all.filter(x=>S.filter==='all'||group(x)===S.filter);
    const tabs = `<div class="filters">${Object.entries({all:'全部',...filters}).map(([k,label])=>`<button data-action="filter" data-id="${k}" aria-pressed="${S.filter===k}">${label}<b>${k==='all'?all.length:all.filter(x=>group(x)===k).length}</b></button>`).join('')}</div>`;
    const canGenerate = can('developer') && projectReqs().some(r=>status(r)!=='confirmed');
    const head = heading(titles[S.page], gates?'R3 检查已确认用例能否覆盖全部验收标准。测试执行与扫描将在第二期接入。':
      board?'选择需求，查看规格与知识库证据，或发起测试草案生成。':'根据已确认的规格和知识库证据生成用例，确认后写入工作区。',
      gates?link('tests','查看草案','test-tube'):canGenerate?btn('generate','生成测试草案','sparkle','btn-primary'):'');
    const headers = gates?['门禁编号','关联需求','依据草案','AC 覆盖','R3 结论','人工处理','']:['需求','规格包','用例数','AC 覆盖','场景类别','草案状态',''];
    const klass = gates?'gate-grid':'test-grid';
    const row = item => {
      const r = gates?reqOf(item.req):item;
      const cases = gates?item.cases:r.draft.cases;
      const ev = gates?E.evaluate(item):E.validate(r);
      const cols = gates?`<span class="mono num">${item.id}</span><span class="subject">${esc(r.title)}<small>${agoText(item.decidedMin)}判定</small></span>
        <span class="meta">v${item.basedOn} · ${cases.length} 条</span>${cover(ev.covered,item.acs.length)}
        <span class="result">${badge(VERDICT[ev.verdict])}</span><span class="c-state">${badge(GATE_STATE[item.state])}</span>`:
        `<span class="subject"><span class="mono num">${r.num}</span>${esc(r.title)}</span><span class="meta">v${r.spec.version}</span>
        <span class="amount">${cases.length} 条</span>${cover(r.acs.length-ev.uncovered.length,r.acs.length)}
        <span class="cats">${CATS.map(cat=>`<i data-cat="${cat}" class="${ev.missingCats.includes(cat)?'off':''}" title="${cat}${ev.missingCats.includes(cat)?'未覆盖':'已覆盖'}">${cat[0]}</i>`).join('')}</span>
        <span class="c-state">${badge(STATES[status(r)])}</span>`;
      return `<a class="list-row ${klass}" href="#/${S.page}/${gates?item.id:r.num}">${cols}${ph('caret-right')}</a>`;
    };
    return `<div class="page">${head}<section class="panel catalog">${tabs}
      <div class="list-head ${klass}">${headers.map(h=>`<span>${h}</span>`).join('')}</div>
      ${rows.length?rows.map(row).join(''):empty(all.length?'没有匹配的记录':'这个项目还没有记录',all.length?'切换筛选条件查看其他记录':gates?'确认测试草案后会在这里看到判定结果':'可切换至支付中心或商城查看样例')}
      <footer class="panel-foot"><span>共 ${rows.length} 条</span><span>${gates?'按判定时的规格与已确认用例计算':'场景顺序　正常 · 边界 · 异常 · 状态转换'}</span></footer></section></div>`;
  }

  const gwt = item => '<div class="tc-gwt">' + [['假如', item.given], ['当', item.when], ['那么', item.then]].map(([label, value]) =>
    '<span class="gwt-line"><b>' + label + '</b><span>' + esc(value) + '</span></span>').join('') + '</div>';

  function caseCard(req, item, edit = false) {
    const controls = edit ? iconBtn('edit', '编辑 ' + item.id, 'pencil-simple', 'data-id="' + esc(item.id) + '"')
      + iconBtn('delete', '删除 ' + item.id, 'trash', 'data-id="' + esc(item.id) + '"') : '';
    const evidence = item.refs.map(ref => '<span>[' + ref + '] ' + esc(req.evidence.find(e => e.ref === ref)?.title) + '</span>');
    return '<article class="tc" data-flag="' + !evidence.length + '"><div class="tc-head"><span class="tc-id">' + esc(item.id)
      + '</span><h3 class="tc-title">' + esc(item.title) + '</h3><span class="cat" data-cat="' + item.cat + '">'
      + ph(CAT_ICON[item.cat]) + item.cat + '</span>' + controls + '</div><div class="tc-meta"><span class="chip">AC'
      + item.ac + '</span><span class="chip">' + SRC[item.source] + '</span><span class="chip">' + KIND[item.kind]
      + '测试</span></div>' + gwt(item) + '<div class="tc-foot">' + ph('quotes')
      + (evidence.join('') || '缺少证据，请编辑用例补充引用') + '</div></article>';
  }

  function draftPage(req) {
    const draft = req.draft, state = status(req), check = E.validate(req);
    const gate = gateOf(draft.gateId), last = historyOf(req)[0];
    const locked = draft.status === 'confirmed';
    const needsGate = locked && (!gate || gate.specVersion !== req.spec.version);
    const mayEdit = editable(req);
    const actions = [
      state !== 'confirmed' && can('developer')
        ? btn('generate', state === 'none' ? '生成测试草案' : '重新生成', 'sparkle', mayEdit ? '' : 'btn-primary') : '',
      mayEdit ? btn('confirm', '确认并写入工作区', 'seal-check', 'btn-primary',
        check.passed && can('maintainer') ? '' : 'disabled aria-describedby="draft-status"') : '',
      needsGate && can('developer') ? btn('gate', state === 'stale' ? '用旧草案检查新版' : '运行质量门禁', 'shield-check') : '',
      gate && !needsGate ? link('gates/' + gate.id, '查看质量门禁', 'arrow-right', 'btn-primary') : '',
    ].join('');
    let description = {
      none: '从验收标准与输入证据生成测试用例。',
      stale: '当前草案基于 v' + draft.basedOn + '，规格已升至 v' + req.spec.version + '。',
      confirmed: draft.confirmedBy + ' 已确认，' + draft.cases.length + ' 条用例已写入演示工作区并锁定。',
      draft: '草案校验通过。核对用例与证据后可确认，随即执行 R3。',
      handoff: '校验重试已用尽。可补充用例证据或重新生成。',
      fail: '请补齐缺少的验收标准、场景或证据，也可重新生成。',
    }[state];
    if (mayEdit && !can('maintainer')) description += ' 确认草案需要 Oliver 或 Henry 的权限。';
    const statusBar = '<div class="draft-status">' + badge(STATES[state]) + '<div id="draft-status">' + esc(description)
      + (last?.state === 'rejected' ? '<div>上次打回 · ' + esc(last.note) + '</div>' : '') + '</div>'
      + (last && last !== gate ? link('gates/' + last.id, last.id, 'caret-right', 'btn-sm') : '') + '</div>';
    const run = req.run ? '<details class="run"' + (req.run.attempts.length > 1 ? ' open' : '') + '><summary>Harness 模拟运行 · '
      + req.run.attempts.length + ' 次尝试 · ' + (req.run.state === 'handed_off' ? '转人工' : '生成成功') + '</summary>'
      + req.run.attempts.map((attempt, index) => '<p>第 ' + (index + 1) + ' 次　'
        + (attempt.feedback ? '收到反馈「' + esc(attempt.feedback) + '」 ' : '')
        + (attempt.errors.length ? attempt.errors.map(e => esc(e.field + ' · ' + e.message)).join('，') : '校验通过') + '</p>').join('')
      + '</details>' : '';
    const checks = '<ul class="checks">' + check.checks.map(c => '<li class="check" data-pass="' + c.pass
      + '"><span class="c-ico">' + ph(c.pass ? 'check' : 'x') + '</span><div><b>' + esc(c.label)
      + '</b><small>' + esc(c.detail) + '</small></div></li>').join('') + '</ul>';
    const acs = '<ol class="acs">' + req.acs.map(a => '<li class="ac"><span class="ac-n">AC'
      + a.i + '</span><details><summary>' + esc(a.title)
      + (check.uncovered.includes(a.i) && state !== 'none' ? ' <small class="gap-label">未覆盖</small>' : '')
      + '</summary>' + gwt(a) + '</details></li>').join('') + '</ol>';
    const evidence = '<ol class="cite-list">' + req.evidence.map(e => '<li class="cite"><span class="ref">' + e.ref
      + '</span><div><b>' + esc(e.title) + '</b><small>' + esc(e.kind + ' · ' + e.loc) + '</small></div></li>').join('') + '</ol>';
    return '<div class="page">' + heading(esc(req.title) + ' <span class="mono faint">' + req.num + '</span>',
      '规格包 v' + req.spec.version + ' 已确认 · 负责人 ' + USERS[req.owner].name, actions)
      + statusBar + run + '<div class="split"><div class="stack">'
      + (state === 'none' ? '' : panel(state === 'stale' ? '按当前规格预检' : '草案校验', checks,
        cover(req.acs.length - check.uncovered.length, req.acs.length)))
      + panel('验收标准', acs, '<span class="chip">' + req.acs.length + ' 条</span>') + panel('输入证据', evidence) + '</div>'
      + panel('测试用例', draft.cases.length ? '<div class="tcs">' + draft.cases.map(c => caseCard(req, c, mayEdit)).join('') + '</div>'
        : empty('暂无用例', '生成草案后可核对用例与证据。', 'test-tube'),
        '<span class="chip">' + draft.cases.length + ' 条</span>' + (mayEdit ? btn('add', '补一条用例', 'plus', 'btn-soft btn-sm') : ''))
      + '</div></div>';
  }

  function render() {
    const req = current();
    if (req) S.project = req.project;
    shell();
    function placeholder(content) { return '<div class="page"><div class="panel">' + content + '</div></div>'; }
    let content;
    if (!can('viewer')) content = placeholder(empty('你不是 ' + S.project + ' 的成员', '切换到有权限的身份后再查看。', 'lock-simple'));
    else if (!S.id) content = listPage();
    else if (!req) content = placeholder(empty('记录不存在', '请返回列表查看当前记录。'));
    else content = S.page === 'gates' ? gateView(gateOf(S.id), req, historyOf(req), helpers) : draftPage(req);
    $('#main').innerHTML = content;
    document.title = (S.id || titles[S.page]) + ' · ShipCycle 质量保障 Min';
  }

  function route() {
    modal.close();
    const [page, id = ''] = location.hash.replace(/^#\/?/, '').split('/');
    S.page = Object.hasOwn(titles, page) ? page : 'tests';
    S.id = id;
    S.filter = 'all';
    render();
    window.scrollTo(0, 0);
  }

  function go(path) {
    if (location.hash === '#/' + path) route();
    else location.hash = '/' + path;
  }

  function toast(message) {
    $('#toasts').innerHTML = '<div class="toast">' + esc(message) + '</div>';
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => $('#toasts').replaceChildren(), 3200);
  }

  function dialog(title, body, label, submit, danger = false) {
    modal.innerHTML = '<form><div class="modal-head"><div class="grow"><h2 id="modal-title">' + esc(title)
      + '</h2></div>' + iconBtn('close', '关闭', 'x') + '</div><div class="modal-body">' + body + '</div><div class="modal-foot">'
      + btn('close', label ? '取消' : '关闭') + (label ? '<button type="submit" class="btn '
        + (danger ? 'btn-danger' : 'btn-primary') + '">' + label + '</button>' : '') + '</div></form>';
    $('form', modal).onsubmit = event => {
      event.preventDefault();
      if (submit) submit(new FormData(event.target), event.target);
    };
    if (!modal.open) modal.showModal();
    modal.scrollTop = 0;
  }

  async function change(mutate, message, destination) {
    if (busy) return;
    busy = true;
    const backup = structuredClone(data);
    try {
      const result = mutate();
      if (db) await db.save(data);
      modal.close();
      if (destination) go(destination(result));
      else render();
      toast(typeof message === 'function' ? message(result) : message);
    } catch (error) {
      data = backup;
      modal.close();
      render();
      toast(error.message);
    } finally {
      busy = false;
    }
  }

  function openGeneration(req) {
    const choices = req ? [req] : projectReqs().filter(r => status(r) !== 'confirmed');
    if (!choices.length) return;
    dialog('Harness 生成测试草案', '<label class="field">需求与规格<select class="input" name="req">'
      + choices.map(r => '<option value="' + r.num + '">' + r.num + ' · ' + esc(r.title) + ' · v' + r.spec.version + '</option>').join('')
      + '</select></label><div id="inputs"></div><label class="field">演示情景<select class="input" name="mode">'
      + '<option value="normal">正常生成</option><option value="retry">字段错误 · 重试后通过</option>'
      + '<option value="handoff">两次校验失败 · 转人工</option></select></label>'
      + '<p class="hint">使用本地样例模拟 Harness。重新生成会替换当前草案，历史门禁记录保留。</p>', '开始生成', async (fields, form) => {
        const target = reqOf(fields.get('req'));
        if (busy || !choices.includes(target) || !can('developer')) return;
        const submit = $('[type=submit]', form);
        form.querySelectorAll('select, [type=submit]').forEach(el => { el.disabled = true; });
        submit.textContent = '正在生成与校验…';
        await new Promise(resolve => setTimeout(resolve, 320));
        if (!modal.open || !form.isConnected) return;
        change(() => E.generate(target, fields.get('mode')), run => run.state === 'handed_off'
          ? '校验失败，已转人工' : '已生成 ' + target.draft.cases.length + ' 条用例', () => 'tests/' + target.num);
      });
    const select = $('[name=req]', modal);
    select.onchange = () => {
      const r = reqOf(select.value);
      $('#inputs').innerHTML = '<div class="run">' + r.acs.length + ' 条验收标准 · ' + r.evidence.length
        + ' 条输入证据<p>' + r.evidence.map(e => esc(e.title)).join('、') + '</p>分析 → 生成 TestCaseSet → 评审</div>';
    };
    select.onchange();
  }

  document.addEventListener('click', event => {
    if (event.target.closest('a.skip')) {
      event.preventDefault();
      $('#main').focus();
      return;
    }
    const control = event.target.closest('[data-action]');
    if (!control || control.disabled) return;
    const {action, id} = control.dataset;
    const req = current();
    const gate = S.page === 'gates' && gateOf(S.id);
    if (action === 'close') modal.close();
    else if (action === 'collapse') { S.collapsed = !S.collapsed; render(); }
    else if (action === 'filter') { S.filter = id; render(); document.querySelector('[data-action="filter"][data-id="' + id + '"]').focus(); }
    else if (action === 'theme') {
      const theme = isDark() ? 'light' : 'dark';
      document.documentElement.dataset.theme = theme;
      try { localStorage.setItem('scq.min.theme', theme); } catch {}
      modal.close();
      render();
    } else if (action === 'project' && roleOf(id)) { S.project = id; go(S.page); }
    else if (action === 'projects') {
      dialog('切换项目', '<div class="choice-list">' + PROJECTS.filter(p => p.roles[S.user]).map(p =>
        btn('project', p.key + ' · ' + p.name, 'columns', '', 'data-id="' + p.key + '"')).join('')
        + (can('viewer') ? '' : '<p class="hint">切换到项目成员身份后可查看项目。</p>') + '</div>');
    } else if (action === 'user') {
      dialog('切换演示身份', '<div class="choice-list">' + Object.values(USERS).map(u =>
        btn('identity', u.name + ' · ' + (PROJECTS.find(p => p.key === S.project).roles[u.login] || '非成员'),
          u.login === S.user ? 'check' : 'user-circle', '', 'data-id="' + u.login + '"')).join('') + '</div>');
    } else if (action === 'identity' && Object.hasOwn(USERS,id)) { S.user = id; modal.close(); render(); }
    else if (action === 'demo') dialog('演示工作区', '<p>Harness 使用样例演示。当前浏览器保存草案和门禁判定。</p>'
      + '<div class="choice-list">' + btn('theme', '切换主题', isDark() ? 'sun' : 'moon')
      + btn('reset', '重置演示数据', 'arrow-counter-clockwise') + '</div>');
    else if (action === 'reset') dialog('重置演示数据', '<p>恢复初始草案和门禁样例。此浏览器中的演示改动将被清除。</p>',
      '重置演示', () => change(() => { data = fresh(); S.user = 'oliver'; S.project = 'PAY'; }, '已恢复初始样例', () => 'tests'), true);
    else if (action === 'generate' && can('developer')) openGeneration(req);
    else if ((action === 'add' || action === 'edit') && editable(req)) {
      const existing = req.draft.cases.find(c => c.id === id);
      openCaseForm(req, existing, helpers, item => change(() => {
        const index = req.draft.cases.findIndex(c => c.id === item.id);
        if (index === -1) req.draft.cases.push(item);
        else req.draft.cases[index] = item;
      }, '已保存用例并重新校验'));
    } else if (action === 'delete' && editable(req)) dialog('删除用例 ' + id, '<p>删除后将重新检查草案覆盖和场景类别。</p>',
      '删除用例', () => change(() => { req.draft.cases = req.draft.cases.filter(c => c.id !== id); }, '已删除用例'), true);
    else if (action === 'confirm' && req && can('maintainer')) dialog('确认并写入工作区',
      '<p>确认后锁定这 ' + req.draft.cases.length + ' 条用例并保存到浏览器演示工作区。随即生成 R3 判定记录。</p>',
      '确认并写入', () => change(() => E.confirm(data, req, me()), '草案已确认，R3 判定已完成', g => 'gates/' + g.id));
    else if (action === 'gate' && req && can('developer')) {
      change(() => E.startGate(data, req), 'R3 判定已完成', g => 'gates/' + g.id);
    } else if (action === 'inspect' && gate && can('viewer')) {
      const item = gate.cases.find(c => c.id === id);
      if (item) dialog('用例快照 · ' + item.id, caseCard({ evidence: gate.evidence || req.evidence }, item));
    } else if (action === 'approve' && gate && can('developer')) dialog('批准门禁',
      '<p>批准 ' + esc(gate.id) + '，保留此次 R3 判定和确认快照。</p>', '批准',
      () => change(() => E.decide(data, gate, 'approve', me()), '已批准'));
    else if (action === 'reject' && gate && can('developer')) dialog('打回门禁',
      '<label class="field">打回原因<textarea class="input" name="note" required maxlength="300" rows="3"></textarea></label>'
      + '<p class="hint">本次 R3 判定保留，系统将创建可编辑草案供重新确认。</p>', '确认打回', (fields, form) => {
        const note = fields.get('note').trim();
        if (!note) {
          $('textarea', form).setCustomValidity('请填写打回原因');
          $('textarea', form).reportValidity();
          $('textarea', form).oninput = event => event.target.setCustomValidity('');
          return;
        }
        change(() => E.decide(data, gate, 'reject', me(), note), '已打回，可继续修改草案');
      }, true);
  });

  (async function init() {
    try { db = await openQualityWorkspace(); }
    catch { toast('本地数据库不可用，本次演示数据仅保留在当前页面。'); }
    data = db?.initial || fresh();
    window.addEventListener('hashchange', route);
    route();
  })();
})();
