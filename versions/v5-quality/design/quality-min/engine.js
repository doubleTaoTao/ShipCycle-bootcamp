/* Min 原型的本地工作流。只处理数据，持久化和身份校验由界面负责。 */
(() => {
  'use strict';
  const categories = ['正常', '边界', '异常', '状态转换'];
  const hasText = s => typeof s === 'string' && s.trim().length > 0;
  const system = '系统 · 规则集 v1（Min）';

  // 历史判定保留当时的验收标准和整份用例。新草稿的编辑不能改变旧结论。
  function snapshot(req, draft, acs, version) {
    const evidence = req.evidence.map(item => item.kind === '规格' && draft.basedOn !== req.spec.version
      ? { ...item, title: '规格包 ' + req.num + ' v' + draft.basedOn, loc: '确认用例时的验收标准' }
      : item);
    return {
      cases: structuredClone(draft.cases), acs: structuredClone(acs),
      evidence: structuredClone(evidence),
      basedOn: draft.basedOn, specVersion: version, confirmedBy: draft.confirmedBy,
    };
  }

  function createState(reqs, gates) {
    const state = structuredClone({ reqs, gates });
    for (const req of state.reqs) {
      req.regen ??= structuredClone(req.draft.cases);
    }
    for (const gate of state.gates) {
      const req = state.reqs.find(r => r.num === gate.req);
      // 演示数据中，旧版已确认集来自独立样例，不能从当前可编辑的草稿中取。
      const source = gate.sourceACs ? {
        cases: req.regen.filter(c => gate.sourceACs.includes(c.ac)),
        basedOn: gate.basedOn, confirmedBy: gate.confirmedBy,
      } : req.draft;
      const acs = gate.checkedACs ? req.acs.filter(a => gate.checkedACs.includes(a.i)) : req.acs;
      Object.assign(gate, snapshot(req, source, acs, gate.specVersion ?? req.spec.version));
      if (source === req.draft) req.draft.gateId = gate.id;
    }
    return state;
  }

  function validate(req, cases = req.draft.cases) {
    const errors = [], checks = [];
    function check(key, label, issues, ok) {
      errors.push(...issues);
      checks.push({ key, label, pass: !issues.length, detail: issues.length
        ? issues.map(e => e.field + ' · ' + e.message).join('；') : ok });
    }
    const fields = [], refs = [], duplicates = [];
    const ids = new Set(), titles = new Set();
    if (!Array.isArray(cases) || !cases.length) {
      fields.push({ field: 'cases', message: '至少需要一条用例' });
      cases = [];
    }
    cases.forEach((value, i) => {
      const c = value || {};
      const error = (key, message) => ({ field: 'cases[' + i + '].' + key, message });
      for (const [k, label] of Object.entries({ id: '用例编号', title: '标题', given: '前置条件', when: '触发动作', then: '预期结果' })) {
        if (!hasText(c[k])) fields.push(error(k, label + '不能为空'));
      }
      if (!req.acs.some(a => a.i === c.ac)) fields.push(error('ac', '请关联当前规格中的验收标准'));
      if (!categories.includes(c.cat)) fields.push(error('cat', '场景类别无效'));
      if (!['spec','code','incident'].includes(c.source)) fields.push(error('source', '来源无效'));
      if (!['unit','api','regression'].includes(c.kind)) fields.push(error('kind', '测试类型无效'));
      if (!Array.isArray(c.refs) || !c.refs.length) refs.push(error('refs', '至少引用一条证据'));
      else if (c.refs.some(n => !req.evidence.some(e => e.ref === n))) refs.push(error('refs', '引用编号不在当前证据中'));
      if (ids.has(c.id)) duplicates.push(error('id', '用例编号重复'));
      ids.add(c.id);
      const key = c.ac + '|' + String(c.title).trim();
      if (titles.has(key)) duplicates.push(error('title', '同一验收标准下的用例标题重复'));
      titles.add(key);
    });
    const uncovered = req.acs.filter(a => !cases.some(c => c?.ac === a.i)).map(a => a.i);
    const missingCats = categories.filter(cat => !cases.some(c => c?.cat === cat));
    const total = req.acs.length;
    check('cover', '每条验收标准至少关联一条用例', uncovered.map(i => ({
      field: 'AC' + i, message: '未覆盖',
    })), total + '/' + total + ' 条已覆盖');
    check('cats', '正常、边界、异常、状态转换四类齐全', missingCats.map(cat => ({
      field: 'cases[].cat', message: '缺少' + cat + '用例',
    })), '四类齐全');
    check('fields', '用例字段完整，关联有效', fields, '结构校验通过');
    check('refs', '每条用例均有有效证据', refs, '证据编号均可追溯');
    check('dup', '无重复用例', duplicates, '编号及同一验收标准下的标题无重复');
    return { passed: !errors.length, uncovered, missingCats, errors, checks };
  }

  // Harness 样例回放。按同一套字段校验生成真实错误和下一次尝试的反馈。
  function generate(req, mode = 'normal') {
    if (req.draft.status === 'confirmed' && req.draft.basedOn === req.spec.version)
      throw new Error('已确认的用例已锁定');
    const attempts = [];
    let cases;
    for (let i = 0; i < 2; i++) {
      const feedback = i ? attempts[i - 1].errors.map(e => e.field + '：' + e.message).join('；') : '';
      cases = structuredClone(req.regen);
      if (cases.length && (mode === 'handoff' || (i === 0 && mode === 'retry'))) cases[0].refs = [];
      const { errors } = validate(req, cases);
      attempts.push({ errors, feedback });
      if (!errors.length) break;
    }
    req.draft = { status: 'draft', basedOn: req.spec.version, cases };
    req.run = {
      kind: 'test_draft', attempts, state: attempts.at(-1).errors.length ? 'handed_off' : 'awaiting_review',
    };
    return req.run;
  }

  // 门禁只统计确认快照里的 AC 映射，不重复执行草案校验，不把跳过算作通过。
  function evaluate(g) {
    const gaps = g.acs.filter(a => !g.cases.some(c => c.ac === a.i));
    const covered = g.acs.length - gaps.length;
    const verdict = gaps.length ? 'block' : 'pass';
    const reason = gaps.length
      ? gaps.map(a => 'AC' + a.i).join('、') + ' 未被已确认用例覆盖'
      : g.acs.length + ' 条验收标准均有已确认用例覆盖';
    const skipped = { status: 'skipped', actual: '—', threshold: '—', note: '未接入，第二期开放' };
    const rules = [
      { id: 'R1', name: '测试失败数', ...skipped },
      { id: 'R2', name: '高风险告警数', ...skipped },
      { id: 'R3', name: '未覆盖的验收标准', status: verdict, threshold: '0 条',
        actual: gaps.length + ' 条', note: '每条验收标准至少关联一条已确认用例' },
    ];
    return { verdict, gaps, covered, reason, rules };
  }

  function startGate(state, req) {
    const draft = req.draft;
    if (draft.status !== 'confirmed') throw new Error('请先确认草案');
    const history = state.gates.filter(g => g.req === req.num);
    if (history.some(g => g.id === draft.gateId && g.specVersion === req.spec.version))
      throw new Error('该确认版本已完成门禁判定');
    const cycle = Math.max(0, ...history.map(g => g.cycle)) + 1;
    const gate = {
      id: req.num + '-G' + cycle, req: req.num, cycle, decidedMin: 0, decidedBy: system, note: '',
      ...snapshot(req, draft, req.acs, req.spec.version),
    };
    gate.state = evaluate(gate).verdict === 'pass' ? 'awaiting_review' : 'blocked';
    state.gates.unshift(gate);
    draft.gateId = gate.id;
    return gate;
  }

  function confirm(state, req, actorName) {
    if (req.draft.status !== 'draft' || req.draft.basedOn !== req.spec.version)
      throw new Error('仅可确认当前规格的草稿');
    if (!validate(req).passed) throw new Error('请先修正草案中的问题');
    Object.assign(req.draft, { status: 'confirmed', confirmedBy: actorName, confirmedMin: 0 });
    return startGate(state, req);
  }

  function decide(state, g, action, actorName, note = '') {
    const req = state.reqs.find(r => r.num === g.req);
    if (g.state !== 'awaiting_review' || evaluate(g).verdict !== 'pass')
      throw new Error('只可处理门禁通过且待批准的记录');
    if (req.draft.status !== 'confirmed' || req.draft.gateId !== g.id || g.specVersion !== req.spec.version)
      throw new Error('请处理当前规格和已确认用例的最新门禁');
    if (action === 'approve') {
      Object.assign(g, { state: 'approved', approvedBy: actorName, approvedMin: 0 });
    } else if (action === 'reject') {
      if (!hasText(note)) throw new Error('请填写打回原因');
      Object.assign(g, { state: 'rejected', note: note.trim(), rejectedBy: actorName, rejectedMin: 0 });
      req.draft = { status: 'draft', basedOn: g.basedOn, cases: structuredClone(g.cases) };
    } else throw new Error('未知审批操作');
    return g;
  }

  globalThis.QualityEngine = { createState, validate, generate, evaluate, startGate, confirm, decide };
})();
