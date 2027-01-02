/* 需求看板：按「该谁动手」分成四栏；栏位由后端 board 接口推导，前端不自行判断。 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowClockwise, ArrowRight, ArrowUpRight, CheckSquareOffset, Code, Columns, Funnel, List, LockKey, LockSimple,
  MagicWand, MagnifyingGlass, Plus, Pulse, Question, RocketLaunch, Scroll, SealCheck, Tray, X,
} from '@phosphor-icons/react';
import { api, type Board, type BoardItem, type Requirement } from '../api';
import { Shell, useWorkbench } from '../shell';
import {
  DeliveryPath, Empty, ErrorView, Loading, Modal, NextBadge, Select, SideSheet, SignalBar, ago, nextTone, toast,
} from '../ui';

const LANES = [
  { key: 'decision', label: '待决定', hint: '澄清 · 发起 · 失败 · 转人工', Icon: Question },
  { key: 'working', label: '处理中', hint: 'AI 澄清 · 规格工作流 · 代码运行', Icon: Pulse },
  { key: 'review', label: '待评审', hint: '采纳 · 确认 · 代码评审', Icon: SealCheck },
  { key: 'delivery', label: '已交付', hint: '代码评审通过后进入此栏', Icon: RocketLaunch },
] as const;

type LaneKey = typeof LANES[number]['key'];
const LANE_LABEL: Record<string, string> = Object.fromEntries(LANES.map(l => [l.key, l.label]));
const ROLE_RANK: Record<string, number> = { viewer: 0, developer: 1, maintainer: 2, owner: 3 };

type ActionDef = {
  label: string; icon: ReactNode; kind: 'clarify' | 'workflow' | 'go';
  to?: (it: BoardItem) => string;
};

const ACTIONS: Record<string, ActionDef> = {
  clarify: { label: 'AI 澄清', icon: <MagicWand />, kind: 'clarify' },
  retry_clarify: { label: '重新澄清', icon: <ArrowClockwise />, kind: 'clarify' },
  accept_clarification: { label: '去采纳', icon: <CheckSquareOffset />, kind: 'go', to: it => `/requirements/${it.requirement.number}` },
  start_workflow: { label: '发起规格工作流', icon: <Scroll />, kind: 'workflow' },
  retry_workflow: { label: '重新发起规格工作流', icon: <ArrowClockwise />, kind: 'workflow' },
  confirm_spec: { label: '查看并确认规格包', icon: <SealCheck />, kind: 'go', to: it => `/specs/${it.latest_spec?.id || ''}` },
  start_code: { label: '发起代码运行', icon: <Code />, kind: 'go', to: it => `/runs?new=${it.requirement.number}` },
  retry_code: { label: '重新发起代码运行', icon: <ArrowClockwise />, kind: 'go', to: it => `/runs?new=${it.requirement.number}` },
  resolve_handoff: { label: '去处理', icon: <ArrowRight />, kind: 'go', to: it => `/runs/${it.latest_run?.number || ''}` },
  watch_run: { label: '查看运行', icon: <ArrowRight />, kind: 'go', to: it => `/runs/${it.latest_run?.number || ''}` },
  review_run: { label: '查看运行', icon: <ArrowRight />, kind: 'go', to: it => `/runs/${it.latest_run?.number || ''}` },
};
const handoffLabel = (kind?: string | null) => (
  kind === 'workflow' ? '去处理规格' : kind === 'code' ? '去处理代码' : kind === 'clarify' ? '去处理澄清' : '去处理'
);
const actionFor = (code: string, runKind?: string | null) => {
  const base = ACTIONS[code];
  if (!base) return undefined;
  if (code === 'resolve_handoff') return { ...base, label: handoffLabel(runKind) };
  return base;
};

function progressOf(it: BoardItem): { pct: number; text: string } | null {
  if (it.stage !== 'working' || !it.latest_run) return null;
  const r = it.latest_run;
  if (r.kind === 'workflow' && r.step_index && r.step_total) return { pct: (r.step_index / r.step_total) * 100, text: `步骤 ${r.step_index}/${r.step_total}` };
  if (r.kind === 'code') return { pct: (Math.max(1, r.cycle_count || 1) / ((r.max_repairs || 3) + 1)) * 100, text: `修复 ${Math.max(0, (r.cycle_count || 1) - 1)}/${r.max_repairs || 3}` };
  return null;
}

function IssueCard({ item, onOpen }: { item: BoardItem; onOpen: (num: string) => void }) {
  const { next } = item;
  const locked = !next.actionable;
  const req = item.requirement;
  const run = item.latest_run;
  const progress = progressOf(item);
  const flag = locked
    ? <span className="issue-flag" title={`需要 ${next.min_role} 及以上`}><LockSimple /></span>
    : item.stage === 'working' && run
      ? <span className="issue-flag running" title="机器处理中">{run.kind === 'workflow' ? <Scroll /> : run.kind === 'code' ? <Code /> : <MagicWand />}</span>
      : null;
  const aria = `${req.number} ${req.title}，${next.label}${locked ? `，需要 ${next.min_role} 及以上` : ''}，负责人 ${req.assignee?.name || '未分配'}`;
  return (
    <button className="issue" type="button" aria-label={aria} onClick={() => onOpen(req.number)}>
      <span className="issue-top"><span className="issue-id">{req.number}</span>{flag}</span>
      <strong className="issue-title">{req.title}</strong>
      <NextBadge next={next} size="sm" />
      {locked && next.min_role !== 'viewer' && <span className="issue-need"><LockSimple />需要 {next.min_role} 及以上</span>}
      {progress && (
        <span className="card-progress">
          <span className="track"><span className="fill" style={{ width: `${Math.min(100, progress.pct)}%` }} /></span>
          <span className="pct">{progress.text}</span>
        </span>
      )}
      <span className="issue-foot">
        <span className="owner"><span className="avatar">{req.assignee?.name?.[0] || '·'}</span><span>{req.assignee?.name || '未分配'}</span></span>
        {item.ci_status && <span className={`ci-flag ci-${item.ci_status}`} data-ci={item.ci_status}>
          {item.ci_status === 'pass' ? 'CI 通过' : item.ci_status === 'fail' ? 'CI 失败' : '待 CI'}</span>}
        <time dateTime={item.updated_at}>{ago(item.updated_at)}</time>
      </span>
    </button>
  );
}

function BoardListView({ items, onOpen }: { items: BoardItem[]; onOpen: (num: string) => void }) {
  return (
    <div className="panel board-list">
      <div className="list-head"><span>编号</span><span>标题</span><span>当前栏</span><span>下一步</span><span>负责人</span><span>更新</span></div>
      {items.map(it => (
        <button key={it.requirement.id} className="list-row" type="button" onClick={() => onOpen(it.requirement.number)}>
          <span className="mono faint c-num">{it.requirement.number}</span>
          <span className="t1">{it.requirement.title}</span>
          <span className="c-stage">{LANE_LABEL[it.stage]}</span>
          <span className="c-next">
            <NextBadge next={it.next} />
            {!it.next.actionable && it.next.min_role !== 'viewer' && <span className="need">需要 {it.next.min_role} 及以上</span>}
          </span>
          <span className="owner c-owner"><span className="avatar">{it.requirement.assignee?.name?.[0] || '·'}</span><span>{it.requirement.assignee?.name || '未分配'}</span></span>
          <time dateTime={it.updated_at}>{ago(it.updated_at)}</time>
        </button>
      ))}
    </div>
  );
}

export function BoardPage() {
  const { project, user } = useWorkbench();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const mine = params.get('mine') === '1';
  const assignee = params.get('assignee') || 'all';
  const stage = (params.get('stage') || 'all') as 'all' | LaneKey;
  const view = (params.get('view') === 'list' || params.get('view') === 'board')
    ? (params.get('view') as 'board' | 'list')
    : (localStorage.getItem('sc.reqView') === 'list' ? 'list' : 'board');

  const [openNum, setOpenNum] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [form, setForm] = useState({ title: '', raw: '' });
  const [formError, setFormError] = useState('');
  const titleRef = useRef<HTMLInputElement | null>(null);

  const patch = (changes: Record<string, string | undefined>) => {
    const p = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => { if (v === undefined || v === '' || v === 'all' || v === '0') p.delete(k); else p.set(k, v); });
    setParams(p, { replace: true });
  };

  const projects = useQuery({ queryKey: ['projects', user], queryFn: api.projects });
  const member = !!projects.data?.some(p => p.key === project);
  const myRole = projects.data?.find(p => p.key === project)?.my_role || null;
  const board = useQuery({
    queryKey: ['board', project, user], queryFn: () => api.board(project), enabled: member,
    refetchInterval: d => (d.state.data?.summary.working ? 2000 : false),
  });
  const sheetDetail = useQuery({ queryKey: ['req', openNum, user], queryFn: () => api.requirement(openNum!), enabled: !!openNum });

  const invalidate = (num?: string) => {
    qc.invalidateQueries({ queryKey: ['board', project] });
    qc.invalidateQueries({ queryKey: ['projects', user] });
    if (num) qc.invalidateQueries({ queryKey: ['req', num] });
  };
  const clarify = useMutation({
    mutationFn: (num: string) => api.clarify(num),
    onSuccess: (_d, num) => { invalidate(num); toast('已发起 AI 澄清'); },
  });
  const workflow = useMutation({
    mutationFn: (num: string) => api.startSpecWorkflow(num),
    onSuccess: (_d, num) => { invalidate(num); toast('已发起规格工作流'); },
  });
  const create = useMutation({
    mutationFn: () => api.createRequirement(project, form.title.trim(), form.raw.trim()),
    onSuccess: (r: Requirement) => {
      invalidate(r.number);
      qc.invalidateQueries({ queryKey: ['reqs'] });
      setNewOpen(false); setForm({ title: '', raw: '' }); setFormError('');
      patch({ q: undefined, mine: undefined, assignee: undefined, stage: undefined, view: undefined });
      toast(`已登记 ${r.number}`);
      setOpenNum(r.number);
    },
    onError: (e: Error) => setFormError(e.message),
  });

  const data: Board | undefined = board.data;
  const all = data?.items || [];
  const summary = data?.summary;
  const filtersOn = !!(q || mine || assignee !== 'all');
  const filtered = useMemo(() => all.filter(it => {
    if (q && !`${it.requirement.number} ${it.requirement.title}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (mine && !it.next.actionable) return false;
    if (assignee === 'me' && it.requirement.assignee?.login !== user) return false;
    if (assignee !== 'all' && assignee !== 'me' && it.requirement.assignee?.login !== assignee) return false;
    return true;
  }), [all, q, mine, assignee, user]);
  const byUpdated = (a: BoardItem, b: BoardItem) => (b.updated_at || '').localeCompare(a.updated_at || '');
  const laneItems = (key: LaneKey) => filtered.filter(it => it.stage === key).sort((a, b) => {
    if (key === 'decision' && a.next.actionable !== b.next.actionable) return a.next.actionable ? -1 : 1;
    return byUpdated(a, b);
  });
  const listItems = filtered.slice().sort((a, b) => LANES.findIndex(l => l.key === a.stage) - LANES.findIndex(l => l.key === b.stage) || byUpdated(a, b));
  const assigneeOptions = useMemo(() => {
    const seen = new Map<string, string>();
    all.forEach(it => { if (it.requirement.assignee) seen.set(it.requirement.assignee.login, it.requirement.assignee.name); });
    return Array.from(seen.entries());
  }, [all]);

  useEffect(() => {
    if (!newOpen) return;
    setFormError('');
    const t = window.setTimeout(() => titleRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [newOpen]);

  const sheetItem = openNum ? all.find(it => it.requirement.number === openNum) : undefined;

  const runAction = (it: BoardItem) => {
    const action = actionFor(it.next.code, it.latest_run?.kind);
    if (!action || !it.next.actionable) return;
    if (action.kind === 'clarify') { clarify.mutate(it.requirement.number); return; }
    if (action.kind === 'workflow') { workflow.mutate(it.requirement.number); return; }
    if (action.kind === 'go' && action.to) {
      setOpenNum(null);
      nav(action.to(it));
    }
  };

  const canCreate = !!myRole && ROLE_RANK[myRole] >= ROLE_RANK.developer;
  const pendingKind: 'clarify' | 'workflow' | null = clarify.isPending ? 'clarify' : workflow.isPending ? 'workflow' : null;
  const actionError = (clarify.error || workflow.error) as Error | null;

  let content: ReactNode;
  if (projects.isLoading) content = <Loading />;
  else if (projects.error) content = <ErrorView error={projects.error} />;
  else if (!member) {
    content = <div className="panel lock"><div className="empty"><div className="big"><LockKey /></div>
      <h2>你不是 {project} 的成员</h2><p>请联系项目 owner 把你加为成员，或在右上角切换开发身份。</p></div></div>;
  } else if (board.isLoading) content = <Loading />;
  else if (board.error) content = <ErrorView error={board.error} />;
  else {
    const lanesShown = stage === 'all' ? LANES : LANES.filter(l => l.key === stage);
    content = (
      <>
        <div className="page-head">
          <div><h1>需求看板</h1><p>{project} · 一句话需求从澄清到交付，按「该谁动手」排列</p></div>
          <div className="actions">
            <button className="btn btn-icon" type="button" aria-label="刷新" data-tip="刷新" onClick={() => board.refetch()}><ArrowClockwise /></button>
            <button className="btn btn-primary" type="button" disabled={!canCreate} data-tip={canCreate ? undefined : '需要 developer 及以上角色'} onClick={() => setNewOpen(true)}><Plus />新建需求</button>
          </div>
        </div>
        {summary && (
          <SignalBar title="当前工作" link={
            <button className="signal-link" type="button" onClick={() => patch({ mine: mine ? undefined : '1' })}>只看待我决定 <ArrowUpRight /></button>
          } items={[
            { key: 'mine', label: '待你决定', count: summary.actionable, tone: 'warn', pressed: mine, active: mine, onClick: () => patch({ mine: mine ? undefined : '1' }) },
            { key: 'working', label: '处理中', count: summary.working, tone: 'info', lamp: true, pressed: stage === 'working', active: stage === 'working', onClick: () => patch({ stage: stage === 'working' ? undefined : 'working' }) },
            { key: 'review', label: '待评审', count: summary.review, tone: 'accent', pressed: stage === 'review', active: stage === 'review', onClick: () => patch({ stage: stage === 'review' ? undefined : 'review' }) },
            ...(summary.error ? [{ key: 'error', label: '失败或转人工', count: summary.error, tone: 'error' as const, onClick: () => patch({ stage: 'decision' }) }] : []),
          ]} />
        )}
        <div className="board-head">
          <div className="board-title">
            <h2>事项</h2>
            <p>{filtersOn ? `${filtered.length} / ${all.length} 条` : `${all.length} 条`} · {project}{filtersOn ? ' · 已筛选' : ''}</p>
            {filtersOn && (
              <span className="filter-tag">已筛选
                <button type="button" aria-label="清除筛选" onClick={() => patch({ q: undefined, mine: undefined, assignee: undefined })}><X /></button>
              </span>
            )}
          </div>
          <div className="board-toolbar">
            <label className="search"><MagnifyingGlass />
              <input className="input" id="q" type="search" placeholder="搜索编号或标题" aria-label="搜索编号或标题" value={q}
                onChange={e => patch({ q: e.target.value })} />
            </label>
            <Select label="按负责人筛选" value={assignee} width={132}
              options={[{ value: 'all', label: '全部负责人' }, { value: 'me', label: '我负责的' },
                ...assigneeOptions.map(([login, name]) => ({ value: login, label: name }))]}
              onChange={v => patch({ assignee: v })} />
            <button className="toggle" type="button" aria-pressed={mine} onClick={() => patch({ mine: mine ? undefined : '1' })}><Funnel />只看我能处理</button>
            <div className="seg" role="group" aria-label="视图切换">
              <button className="seg-btn" type="button" aria-label="看板视图" aria-pressed={view === 'board'} onClick={() => { localStorage.setItem('sc.reqView', 'board'); patch({ view: undefined }); }}><Columns /></button>
              <button className="seg-btn" type="button" aria-label="列表视图" aria-pressed={view === 'list'} onClick={() => { localStorage.setItem('sc.reqView', 'list'); patch({ view: 'list' }); }}><List /></button>
            </div>
          </div>
        </div>
        {all.length === 0 ? (
          <div className="panel"><Empty icon={<Tray />} title="这里还没有需求">
            <button className="btn btn-primary" style={{ marginTop: 12 }} type="button" disabled={!canCreate} onClick={() => setNewOpen(true)}><Plus />新建需求</button>
          </Empty></div>
        ) : view === 'list' ? (
          listItems.length ? <BoardListView items={listItems} onOpen={setOpenNum} /> : <div className="panel"><Empty icon={<Tray />} title="没有符合条件的需求">调整搜索或筛选后再试</Empty></div>
        ) : (
          <div className={`board-lanes${stage !== 'all' ? ' focus' : ''}`}>
            {lanesShown.map(l => {
              const items = laneItems(l.key);
              const Icon = l.Icon;
              return (
                <section key={l.key} className="board-lane" data-stage={l.key} aria-label={l.label}>
                  <div className="lane-head">
                    <button className="lane-name" type="button" aria-pressed={stage === l.key}
                      title={stage === l.key ? '点击取消只看此栏' : '点击只看此栏'}
                      onClick={() => patch({ stage: stage === l.key ? undefined : l.key })}>
                      <span className="lane-ico"><Icon /></span><h3>{l.label}</h3><span className="lane-count">{items.length}</span>
                    </button>
                  </div>
                  <p className="lane-hint">{l.hint}{filtersOn ? ' · 已筛选' : ''}</p>
                  <div className="lane-cards">
                    {items.length
                      ? items.map(it => <IssueCard key={it.requirement.id} item={it} onOpen={setOpenNum} />)
                      : <p className="lane-empty">{filtersOn ? '没有符合条件的需求' : '这一栏暂时是空的'}</p>}
                  </div>
                </section>
              );
            })}
          </div>
        )}
        <div className="sr" role="status">{summary ? `待你决定 ${summary.actionable} 条，处理中 ${summary.working} 条，待评审 ${summary.review} 条` : ''}</div>
        <SideSheet open={!!sheetItem} onClose={() => setOpenNum(null)} labelledBy="board-sheet-title">
          {sheetItem && (
            <>
              <div className="sheet-inner">
                <div className="sheet-head">
                  <div className="grow">
                    <div className="sheet-kicker">
                      <span className="mono faint">{sheetItem.requirement.number}</span>
                      <NextBadge next={sheetItem.next} />
                    </div>
                    <h2 className="sheet-title" id="board-sheet-title">{sheetItem.requirement.title}</h2>
                  </div>
                  <button className="icon-btn" type="button" aria-label="关闭" onClick={() => setOpenNum(null)}><X /></button>
                </div>
                <div className="sheet-body">
                  {sheetDetail.isLoading ? <p className="faint">加载中…</p> : (
                    <>
                      {sheetDetail.data?.raw_text && <blockquote className="quote">{sheetDetail.data.raw_text}</blockquote>}
                      <div className="next-card" style={{ '--tone': `var(--${nextTone(sheetItem.next.tone)})` } as React.CSSProperties}>
                        <Scroll aria-hidden="true" /><div><b>{sheetItem.next.label}</b><small>{sheetItem.next.hint}</small></div>
                      </div>
                      <dl className="kv">
                        <dt>负责人</dt><dd>{sheetItem.requirement.assignee?.name || '未分配'}</dd>
                        <dt>当前栏位</dt><dd>{LANE_LABEL[sheetItem.stage]}</dd>
                        <dt>下一步</dt><dd>{sheetItem.next.label}</dd>
                        {sheetItem.latest_spec && <><dt>规格包</dt><dd>v{sheetItem.latest_spec.version} · {sheetItem.latest_spec.status === 'confirmed' ? '已确认' : sheetItem.latest_spec.status === 'superseded' ? '已作废' : '草稿'}</dd></>}
                        {sheetItem.latest_run && <><dt>最近运行</dt><dd><span className="mono">{sheetItem.latest_run.number}</span></dd></>}
                      </dl>
                      <h3 className="sec-title" style={{ margin: '20px 0 8px' }}>交付路径</h3>
                      <DeliveryPath phase={sheetItem.phase} next={sheetItem.next} layout="vertical" />
                    </>
                  )}
                </div>
                <div className="sheet-foot">
                  {actionFor(sheetItem.next.code, sheetItem.latest_run?.kind) && (
                    <button className="btn btn-primary" type="button" disabled={!sheetItem.next.actionable || !!pendingKind}
                      onClick={() => runAction(sheetItem)}>
                      {pendingKind ? <ArrowClockwise /> : actionFor(sheetItem.next.code, sheetItem.latest_run?.kind)!.icon}
                      {pendingKind ? '发起中…' : actionFor(sheetItem.next.code, sheetItem.latest_run?.kind)!.label}
                    </button>
                  )}
                  {!sheetItem.next.actionable && sheetItem.next.min_role !== 'viewer' && <p className="why"><LockSimple />需要 {sheetItem.next.min_role} 及以上角色</p>}
                  {actionError && <p role="alert" className="form-error" style={{ justifyContent: 'center' }}>{actionError.message}</p>}
                  <button className="sheet-link" type="button" onClick={() => { setOpenNum(null); nav(`/requirements/${sheetItem.requirement.number}`); }}>
                    打开完整详情 <ArrowRight />
                  </button>
                </div>
              </div>
            </>
          )}
        </SideSheet>
        <Modal open={newOpen} onClose={() => setNewOpen(false)} labelledBy="new-req-title">
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (!form.title.trim()) { setFormError('请填写事项标题'); titleRef.current?.focus(); return; } if (!form.raw.trim()) { setFormError('请填写问题与目标'); return; } create.mutate(); }} noValidate>
            <div className="modal-head">
              <div className="grow"><h2 id="new-req-title">新建需求</h2><p>先记录问题和目标，后续再澄清、确认规格与授权</p></div>
              <button className="icon-btn" type="button" aria-label="关闭" onClick={() => setNewOpen(false)}><X /></button>
            </div>
            <div className="modal-body">
              <label className="field">事项标题 <span className="chip" style={{ marginLeft: 4 }}>{project}</span>
                <input ref={titleRef} className="input" value={form.title} maxLength={80} placeholder="例如：订单取消后释放预占"
                  onChange={e => setForm({ ...form, title: e.target.value })} />
              </label>
              <label className="field">问题与目标
                <textarea className="input" value={form.raw} maxLength={600} placeholder="说明现场问题和希望达到的结果"
                  onChange={e => setForm({ ...form, raw: e.target.value })} />
              </label>
              {formError && <p className="form-error" role="alert">{formError}</p>}
            </div>
            <div className="modal-foot">
              <span className="note">登记后在卡片上发起 AI 澄清</span>
              <button className="btn" type="button" onClick={() => setNewOpen(false)}>取消</button>
              <button className="btn btn-primary" type="submit" disabled={create.isPending}><Plus />{create.isPending ? '登记中…' : '登记需求'}</button>
            </div>
          </form>
        </Modal>
      </>
    );
  }

  return <Shell crumbs={['需求看板']} wide><div className="page board-page">{content}</div></Shell>;
}
