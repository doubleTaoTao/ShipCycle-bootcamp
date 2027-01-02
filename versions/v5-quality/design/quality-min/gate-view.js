/* Render one immutable AC / case snapshot. The human decision is separate from R3. */
globalThis.gateView = function (g, req, history, helpers) {
  const { ph, esc, badge, can, agoText, VERDICT, GATE_STATE } = helpers;
  const result = QualityEngine.evaluate(g);
  const verdict = VERDICT[result.verdict];
  const latest = history[0];
  const historical = g.id !== latest.id || req.spec.version !== g.specVersion;
  const pending = !historical && g.state === 'awaiting_review' && req.draft.gateId === g.id;
  const draftLink = `#/tests/${esc(req.num)}`;
  const inspect = (c, content) => `<button type="button" class="gv-inspect" data-action="inspect"
    data-id="${esc(c.id)}" aria-label="查看用例 ${esc(c.id)} ${esc(c.title)}"
    title="${esc(c.id)} · ${esc(c.title)}">${content}</button>`;

  function actions() {
    if (pending && can('developer')) return `
      <button type="button" class="btn" data-action="reject">${ph('arrow-counter-clockwise')}打回</button>
      <button type="button" class="btn btn-primary" data-action="approve">${ph('seal-check')}批准</button>`;
    if (latest.id !== g.id) return `<a class="btn" href="#/gates/${esc(latest.id)}">查看最新门禁${ph('arrow-right')}</a>`;
    const label = historical ? '查看新版草案' : g.state === 'blocked' ? '去补齐草案'
      : g.state === 'rejected' ? '去修改草案' : '查看测试草案';
    return `<a class="btn" href="${draftLink}">${label}${ph('arrow-right')}</a>`;
  }

  function decision() {
    if (g.state === 'approved') return `${esc(g.approvedBy)} 已批准 · ${agoText(g.approvedMin)}`;
    if (g.state === 'rejected') return `${esc(g.rejectedBy || g.decidedBy)} 已打回 · ${esc(g.note)}`;
    if (pending && !can('developer')) return '请由开发者或更高权限的成员处理。';
    return esc(g.note);
  }

  function ruleRow(rule) {
    const skipped = rule.status === 'skipped';
    const status = skipped ? { label: '已跳过', tone: 'neutral', icon: 'circle-dashed' } : VERDICT[rule.status];
    return `<tr data-skipped="${skipped}" data-hit="${rule.status === 'block'}">
      <th scope="row"><span class="r-name"><span class="mono">${rule.id}</span>${esc(rule.name)}</span></th>
      <td class="num" data-label="阈值">${esc(rule.threshold)}</td>
      <td class="num" data-label="实际">${esc(rule.actual)}</td>
      <td>${badge(status)}</td>
      <td class="gv-detail">${esc(rule.note)}</td>
    </tr>`;
  }

  function matrixRow(ac) {
    const gap = result.gaps.some(a => a.i === ac.i);
    return `<tr class="${gap ? 'gap' : ''}">
      <th scope="row"><span class="mono">AC${ac.i}</span>${esc(ac.title)}</th>
      ${g.cases.map(c => c.ac === ac.i ? `<td class="on">${inspect(c, ph('check'))}</td>` : '<td>·</td>').join('')}
      <td class="m-state">${gap ? '未覆盖' : '已覆盖'}</td>
    </tr>`;
  }

  const note = decision();
  return `<div class="page gate-view">
    <div class="pagehead">
      <div><h1>质量门禁 <span class="mono faint">${esc(g.id)}</span></h1>
      <p><a href="${draftLink}">${esc(req.num)} · ${esc(req.title)} ${ph('caret-right')}</a></p></div>
      ${history.length > 1 ? `<nav class="tabs" aria-label="判定历史">${history.map(item =>
        `<a class="tab" href="#/gates/${esc(item.id)}" ${item.id === g.id ? 'aria-current="page"' : ''}>
        第 ${item.cycle} 轮 · ${esc(GATE_STATE[item.state].label)}</a>`).join('')}</nav>` : ''}
    </div>
    ${historical ? `<div class="banner">${ph('clock')}<span>历史记录只读。以下为判定时的规格 v${g.specVersion} 和用例快照。</span></div>` : ''}
    <section class="verdict" data-tone="${verdict.tone}">
      <div class="verdict-ico">${ph(verdict.icon)}</div>
      <div class="grow">
        <h2>R3 覆盖检查${verdict.label} ${badge(GATE_STATE[g.state])}</h2>
        <p>${esc(result.reason)}。</p>
        ${note ? `<p class="gv-note">${note}</p>` : ''}
      </div>
      <div class="v-acts">${actions()}</div>
    </section>
    <div class="stack">
      <section class="panel">
        <div class="panel-head"><h2>判定依据</h2><span class="chip">规则集 v1 · Min</span></div>
        <div class="panel-body">
          <div class="decision-meta">
            <div class="dm"><span>检查规格</span><b>规格包 v${g.specVersion} · ${g.acs.length} 条 AC</b></div>
            <div class="dm"><span>已确认用例</span><b>${g.cases.length} 条 · 基于 v${g.basedOn}</b></div>
            <div class="dm"><span>草案确认人</span><b>${esc(g.confirmedBy)}</b></div>
            <div class="dm"><span>系统判定</span><b>${agoText(g.decidedMin)}</b></div>
          </div>
          <table class="rules" aria-label="门禁规则执行明细">
            <thead><tr><th>规则</th><th>阈值</th><th>实际</th><th>结论</th><th>说明</th></tr></thead>
            <tbody>${result.rules.map(ruleRow).join('')}</tbody>
          </table>
        </div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>覆盖矩阵</h2><span class="chip">${result.covered}/${g.acs.length} 条 AC 已覆盖</span></div>
        <div class="panel-body">
          <div class="matrix-wrap" tabindex="0" role="region" aria-label="按验收标准和已确认用例查看覆盖关系">
            <table class="matrix"><thead><tr><th scope="col">验收标准</th>
              ${g.cases.map(c => `<th scope="col">${inspect(c, esc(c.id))}</th>`).join('')}
              <th scope="col">覆盖状态</th></tr></thead>
              <tbody>${g.acs.map(matrixRow).join('')}</tbody>
            </table>
          </div>
          ${result.gaps.length ? `<p class="matrix-note">${ph('warning')}未覆盖项 · ${result.gaps.map(a => 'AC' + a.i + ' ' + esc(a.title)).join('、')}</p>` : ''}
          <p class="matrix-note">${ph('info')}点击编号或对勾查看已确认用例。矩阵展示用例关联，测试尚未执行。</p>
        </div>
      </section>
    </div>
  </div>`;
};
