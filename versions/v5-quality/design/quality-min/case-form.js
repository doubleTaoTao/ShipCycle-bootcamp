/* 编辑独立副本，保存后由工作区重新校验整份草案。 */
globalThis.openCaseForm = function (req, existing, helpers, onSave) {
  'use strict';
  const { esc, ph, CATS, SRC, KIND } = helpers;
  const dialog = document.querySelector('#modal');
  const cases = req.draft.cases;
  const highest = Math.max(0, ...cases.map(c => Number(/^TC-(\d+)$/.exec(c.id)?.[1] || 0)));
  const target = req.acs.find(a => !cases.some(c => c.ac === a.i)) || req.acs[0];
  const item = existing || {
    id: 'TC-' + String(highest + 1).padStart(2, '0'),
    ac: target.i, cat: CATS.find(cat => !cases.some(c => c.cat === cat)) || target.cat,
    source: 'spec', kind: 'unit', refs: req.evidence.slice(0, 1).map(e => e.ref),
  };
  const error = key => `<span class="form-error" id="err-${key}" role="alert" hidden></span>`;
  const text = (key, label) => `<div class="field"><label for="case-${key}">${label}</label>
    <input class="input" id="case-${key}" name="${key}" value="${esc(item[key] ?? '')}" required
      autocomplete="off" aria-describedby="err-${key}" ${key === 'title' ? 'autofocus' : ''}>
    ${error(key)}</div>`;
  const select = (key, label, options) => `<div class="field"><label for="case-${key}">${label}</label>
    <select class="input" id="case-${key}" name="${key}" required>
      ${options.map(([value, name]) => `<option value="${esc(value)}"${item[key] === value ? ' selected' : ''}>${esc(name)}</option>`).join('')}
    </select></div>`;
  dialog.innerHTML = `<form id="caseForm" novalidate>
    <div class="modal-head">
      <div class="grow"><h2 id="modal-title">${existing ? '编辑用例' : '补一条用例'}</h2>
        <p>${esc(req.num)} · ${esc(item.id)} · 以下各项均为必填</p></div>
      <button class="icon-btn" type="button" data-action="close" aria-label="关闭">${ph('x')}</button>
    </div>
    <div class="modal-body">
      ${text('title', '用例标题')}
      ${select('ac', '关联验收标准', req.acs.map(a => [a.i, 'AC' + a.i + ' · ' + a.title]))}
      <div class="field" role="radiogroup" aria-labelledby="case-cats" aria-required="true">
        <span id="case-cats">场景类别</span>
        <div class="seg-radio">${CATS.map(cat => `<label><input type="radio" name="cat" required
          value="${esc(cat)}"${cat === item.cat ? ' checked' : ''}>${esc(cat)}</label>`).join('')}</div>
      </div>
      <div class="field-row">
        ${select('source', '来源', Object.entries(SRC))}
        ${select('kind', '测试类型', Object.entries(KIND))}
      </div>
      ${text('given', '假如 · 前置条件')}
      ${text('when', '当 · 触发动作')}
      ${text('then', '那么 · 预期结果')}
      <div class="field" role="group" aria-labelledby="case-refs">
        <span id="case-refs">证据引用（至少选择一条）</span>
        ${req.evidence.map(e => `<label class="checkbox">
          <input type="checkbox" name="refs" value="${e.ref}" aria-describedby="err-refs"${item.refs.includes(e.ref) ? ' checked' : ''}>
          <span><span class="mono">[${e.ref}]</span>${esc(e.title)}</span></label>`).join('')}
        ${error('refs')}
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn" type="button" data-action="close">取消</button>
      <button class="btn btn-primary" type="submit">${existing ? '保存' : '添加'}并重新校验</button>
    </div>
  </form>`;
  const form = dialog.querySelector('#caseForm');
  form.onsubmit = event => {
    event.preventDefault();
    const data = new FormData(form);
    const result = {
      id: item.id, ac: Number(data.get('ac')), cat: data.get('cat'),
      source: data.get('source'), kind: data.get('kind'), refs: data.getAll('refs').map(Number),
    };
    const labels = { title: '用例标题', given: '前置条件', when: '触发动作', then: '预期结果' };
    const errors = {};
    for (const [key, label] of Object.entries(labels)) {
      result[key] = data.get(key).trim();
      if (!result[key]) errors[key] = '请填写' + label;
    }
    if (cases.some(c => c.id !== result.id && c.ac === result.ac && c.title.trim() === result.title)) {
      errors.title = '该验收标准下已有同名用例，请更换标题';
    }
    if (!result.refs.length) errors.refs = '请至少选择一条证据';
    for (const key of [...Object.keys(labels), 'refs']) {
      const el = form.querySelector('#err-' + key);
      el.hidden = !errors[key];
      el.textContent = errors[key] || '';
      form.querySelectorAll('[name="' + key + '"]').forEach(input =>
        input.setAttribute('aria-invalid', String(Boolean(errors[key]))));
    }
    const first = form.querySelector('[aria-invalid="true"]');
    if (first) return first.focus();
    if (!form.reportValidity()) return;
    dialog.close();
    onSave(result);
  };
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
};
