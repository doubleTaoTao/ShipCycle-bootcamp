import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowClockwise, ChatCircleDots, Code, Eye, MagicWand, MagnifyingGlass, Play, Pulse } from '@phosphor-icons/react';
import { api, type Run } from '../api';
import { Shell, useWorkbench } from '../shell';
import {
  Empty, ErrorView, KIND_LABEL, LIVE_STATES, Loading, Metric, Progress, RUN_TONE, RunBadge, Tabs, Tokens, duration,
} from '../ui';

const KIND_ICON: Record<string, JSX.Element> = { code: <Code />, clarify: <MagicWand />, chat: <ChatCircleDots /> };

const FILTERS: [string, string, (r: Run) => boolean][] = [
  ['all', '全部', () => true],
  ['live', '进行中', r => LIVE_STATES.has(r.state)],
  ['mine', '待我处理', r => r.state === 'awaiting_review' || r.state === 'handed_off'],
];

function NewCodeRun({ prefill, onClose }: { prefill: string; onClose: () => void }) {
  const { project } = useWorkbench();
  const nav = useNavigate();
  const [task, setTask] = useState(prefill ? `完成需求 ${prefill} 的验收标准，并让 pytest 通过` : '');
  const [req, setReq] = useState(prefill);
  const start = useMutation({
    mutationFn: () => api.startCode(project, task, req || undefined),
    onSuccess: d => nav(`/runs/${d.run.number}`),
  });
  return (
    <form className="panel" style={{ marginBottom: 12 }}
      onSubmit={e => { e.preventDefault(); if (task) start.mutate(); }}>
      <div className="panel-head"><h2>发起代码运行</h2>
        <button className="btn btn-ghost btn-sm ml-auto" type="button" onClick={onClose}>收起</button></div>
      <div className="panel-body" style={{ display: 'grid', gap: 10 }}>
        <textarea className="input" style={{ height: 76 }} aria-label="代码任务描述" value={task}
          placeholder="例如：给 orders/refund.py 的退款补金额上限校验，超限返回 422" onChange={e => setTask(e.target.value)} />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input className="input mono" style={{ width: 168 }} placeholder="关联需求（可选）" aria-label="关联需求编号"
            value={req} onChange={e => setReq(e.target.value)} />
          <button className="btn btn-primary" type="submit" disabled={start.isPending || !task}>
            <Play />{start.isPending ? '执行中…' : '发起'}</button>
          {start.error && <span role="alert" style={{ color: 'var(--error)', fontSize: 13 }}>{start.error.message}</span>}
        </div>
      </div>
    </form>
  );
}

export function RunList() {
  const { project, user } = useWorkbench();
  const [params] = useSearchParams();
  const prefill = params.get('new') || '';
  const [showNew, setShowNew] = useState(!!prefill);
  const [tab, setTab] = useState('all');
  const [kw, setKw] = useState('');
  const q = useQuery({
    queryKey: ['runs', project, user], queryFn: () => api.runs(project),
    refetchInterval: d => (d.state.data?.some(r => LIVE_STATES.has(r.state)) ? 2000 : false),
  });
  const all = q.data || [];
  const needle = kw.toLowerCase();
  const match = (r: Run) => (r.number + r.title + (r.requirement?.number || '') + r.trace_id).toLowerCase().includes(needle);
  const shown = all.filter(r => FILTERS.find(t => t[0] === tab)![2](r) && match(r));
  const done = all.filter(r => !LIVE_STATES.has(r.state));
  const ok = done.filter(r => r.state === 'succeeded' || r.state === 'awaiting_review').length;
  const tokens = all.reduce((s, r) => s + (r.prompt_tokens || 0) + (r.completion_tokens || 0), 0);
  const live = all.filter(r => LIVE_STATES.has(r.state)).length;

  let body;
  if (q.isLoading) body = <Loading />;
  else if (q.error) body = <ErrorView error={q.error} />;
  else body = (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>运行</h1>
          <p>每一次 AI 行为都是一次运行：输入、调用、验证和停止原因都可追溯</p>
        </div>
        <div className="actions">
          {live > 0 && <span className="live"><span className="lamp" />{live} 个进行中</span>}
          <div className="metric-row">
            <Metric label="通过率">
              {done.length ? Math.round((ok / done.length) * 100) : '—'}<small>% · {ok}/{done.length}</small>
            </Metric>
            <Metric label="累计 Token"><Tokens v={tokens} /></Metric>
          </div>
          <button className="btn btn-icon" type="button" aria-label="刷新" data-tip="刷新" onClick={() => q.refetch()}>
            <ArrowClockwise /></button>
          <button className="btn btn-primary" type="button" onClick={() => setShowNew(!showNew)}><Code />发起代码运行</button>
        </div>
      </div>

      {showNew && <NewCodeRun prefill={prefill} onClose={() => setShowNew(false)} />}

      <div className="panel">
        <div className="panel-head" style={{ padding: '10px 12px' }}>
          <Tabs value={tab} onChange={setTab}
            items={FILTERS.map(([k, l, f]) => ({ key: k, label: l, count: all.filter(f).length }))} />
          <div className="search ml-auto"><MagnifyingGlass />
            <input className="input" placeholder="编号、需求或 Trace ID" aria-label="搜索运行" value={kw}
              onChange={e => setKw(e.target.value)} />
          </div>
        </div>

        <div className="rows">
          {shown.length ? shown.map(r => {
            const repairs = Math.max(0, r.cycle_count - 1);
            const pct = r.kind === 'code' ? (r.cycle_count / (r.max_repairs + 1)) * 100 : 0;
            return (
              <Link key={r.id} className="row row--runs" to={`/runs/${r.number}`}>
                <span className="ico-box">{KIND_ICON[r.kind]}</span>
                <span style={{ minWidth: 0 }}>
                  <span className="t1" style={{ display: 'block' }}>
                    <span className="mono faint" style={{ marginRight: 6 }}>{r.number}</span>{r.title}
                  </span>
                  <span className="t2">
                    <span>{KIND_LABEL[r.kind]}</span>
                    {r.requirement && <span className="mono">{r.requirement.number}</span>}
                    <span>责任人 {r.responsible?.name}</span>
                    <span>{r.runner}</span>
                  </span>
                </span>
                <RunBadge state={r.state} size="sm" />
                {r.kind === 'code'
                  ? <Progress tone={RUN_TONE[r.state] || 'neutral'} pct={pct} text={`修复 ${repairs}/${r.max_repairs}`} />
                  : <span className="progress"><span className="progress-text">—</span></span>}
                <span className="mono faint dur">{duration(r.started_at, r.finished_at)}</span>
                <span className="hover-act" aria-hidden="true"><Eye /></span>
              </Link>
            );
          }) : (
            <Empty icon={<Pulse />} title="没有符合条件的运行">
              澄清需求、和研发助理对话或发起代码运行都会产生运行记录
            </Empty>
          )}
        </div>
        <div className="panel-foot">共 {shown.length} 条</div>
      </div>
    </div>
  );
  return <Shell crumbs={['运行']}>{body}</Shell>;
}
