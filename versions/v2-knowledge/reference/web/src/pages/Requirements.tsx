import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowClockwise, Check, Code, MagicWand, MagnifyingGlass, Plus, Scroll, Tray,
} from '@phosphor-icons/react';
import { api, type Requirement, type Run } from '../api';
import { Shell, useWorkbench } from '../shell';
import {
  Badge, Empty, ErrorView, KIND_LABEL, Loading, ReqBadge, RunBadge, SpecBadge, Tabs, ago, toast,
} from '../ui';

const FILTERS: [string, string][] = [
  ['all', '全部'], ['pending', '待澄清'], ['clarified', '已澄清'], ['active', '进行中'], ['done', '已完成'],
];

export function RequirementList() {
  const { project, user } = useWorkbench();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['reqs', project, user], queryFn: () => api.requirements(project) });
  const [tab, setTab] = useState('all');
  const [kw, setKw] = useState('');
  const [draft, setDraft] = useState<{ title: string; raw: string } | null>(null);
  const create = useMutation({
    mutationFn: () => api.createRequirement(project, draft!.title, draft!.raw),
    onSuccess: () => { setDraft(null); qc.invalidateQueries({ queryKey: ['reqs', project] }); },
  });
  const all = q.data || [];
  const shown = all.filter(r => (tab === 'all' || r.status === tab) && (r.number + r.title).toLowerCase().includes(kw.toLowerCase()));

  let body;
  if (q.isLoading) body = <Loading />;
  else if (q.error) body = <ErrorView error={q.error} />;
  else body = (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>需求</h1>
          <p>{project} · 一句话需求经 AI 澄清、人工采纳后进入交付</p>
        </div>
        <div className="actions">
          <button className="btn btn-icon" type="button" aria-label="刷新" data-tip="刷新" onClick={() => q.refetch()}>
            <ArrowClockwise /></button>
          <button className="btn btn-primary" type="button" onClick={() => setDraft({ title: '', raw: '' })}>
            <Plus />新建需求</button>
        </div>
      </div>

      {draft && (
        <form className="panel" style={{ marginBottom: 12 }}
          onSubmit={e => { e.preventDefault(); if (draft.title && draft.raw) create.mutate(); }}>
          <div className="panel-head"><h2>新建需求</h2>
            <button className="btn btn-ghost btn-sm ml-auto" type="button" onClick={() => setDraft(null)}>收起</button></div>
          <div className="panel-body" style={{ display: 'grid', gap: 10 }}>
            <input className="input" placeholder="标题" aria-label="需求标题" value={draft.title}
              onChange={e => setDraft({ ...draft, title: e.target.value })} />
            <input className="input" placeholder="一句话需求，例如：退款不能超过原订单金额" aria-label="一句话需求"
              value={draft.raw} onChange={e => setDraft({ ...draft, raw: e.target.value })} />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button className="btn btn-primary" type="submit" disabled={create.isPending || !draft.title || !draft.raw}>
                <Plus />登记</button>
              <button className="btn" type="button" onClick={() => setDraft(null)}>取消</button>
              {create.error && <span role="alert" style={{ color: 'var(--error)', fontSize: 13 }}>{create.error.message}</span>}
            </div>
          </div>
        </form>
      )}

      <div className="panel">
        <div className="panel-head" style={{ padding: '10px 12px' }}>
          <Tabs value={tab} onChange={setTab}
            items={FILTERS.map(([k, l]) => ({
              key: k, label: l, count: k === 'all' ? all.length : all.filter(r => r.status === k).length,
            }))} />
          <div className="search ml-auto"><MagnifyingGlass />
            <input className="input" placeholder="搜索编号或标题" aria-label="搜索需求" value={kw}
              onChange={e => setKw(e.target.value)} />
          </div>
        </div>
        <div className="rows">
          {shown.length ? shown.map(r => (
            <Link key={r.id} className="row row--reqs" to={`/requirements/${r.number}`}>
              <span className="mono faint">{r.number}</span>
              <span className="t1">{r.title}</span>
              <ReqBadge status={r.status} size="sm" />
              <span className="t2"><span className="avatar">{r.assignee?.name[0]}</span>{r.assignee?.name}</span>
              <span className="faint" style={{ fontSize: 12.5 }}>{ago(r.created_at)}</span>
            </Link>))
            : <Empty icon={<Tray />} title="这里还没有需求">在研发助理里说一句需求，或点击「新建需求」</Empty>}
        </div>
        <div className="panel-foot">共 {shown.length} 条</div>
      </div>
    </div>
  );
  return <Shell crumbs={['需求']}>{body}</Shell>;
}

function ClarPanel({ req, run }: { req: Requirement; run: Run | undefined }) {
  const qc = useQueryClient();
  const out = run?.output as { user_story: string; acceptance_criteria: string[]; tasks: string[] } | undefined;
  const [ac, setAc] = useState<boolean[]>([]);
  const [tk, setTk] = useState<boolean[]>([]);
  useEffect(() => { if (out) { setAc(out.acceptance_criteria.map(() => true)); setTk(out.tasks.map(() => true)); } }, [run?.id]); // eslint-disable-line
  const refresh = () => { qc.invalidateQueries({ queryKey: ['req', req.number] }); qc.invalidateQueries({ queryKey: ['reqs'] }); };
  const clarify = useMutation({ mutationFn: () => api.clarify(req.number), onSuccess: refresh });
  const accept = useMutation({
    mutationFn: () => api.accept(req.number, ac.flatMap((v, i) => (v ? [i] : [])), tk.flatMap((v, i) => (v ? [i] : []))),
    onSuccess: refresh,
  });
  const accepted = req.status !== 'pending';
  const err = clarify.error || accept.error;

  if (accepted) return (
    <div className="panel">
      <div className="panel-head"><h2>已采纳的规格</h2>
        <span className="ml-auto"><Badge tone="accent" glyph={<Check />}>已采纳</Badge></span></div>
      <div className="panel-body">
        <p className="sec-title">用户故事</p>
        <p style={{ margin: '0 0 16px' }}>{req.user_story}</p>
        <p className="sec-title">验收标准</p>
        <ul className="checks">{(req.acceptance_criteria || []).map((a, i) =>
          <li key={i}><span className="mono">AC{i + 1}</span><span>{a}</span></li>)}</ul>
        <p className="sec-title">任务</p>
        <ul className="checks">{(req.tasks || []).map(t =>
          <li key={t.id}><span className="mono">T{t.seq}</span><span>{t.title}</span></li>)}</ul>
      </div>
    </div>
  );

  if (!run) return (
    <div className="panel">
      <div className="empty">
        <div className="big"><MagicWand /></div>
        <h2>还没有澄清结果</h2>
        <p>让 AI 把一句话整理成用户故事、验收标准和任务</p>
        <div style={{ marginTop: 16 }}>
          <button className="btn btn-primary" type="button" disabled={clarify.isPending} onClick={() => clarify.mutate()}>
            <MagicWand />{clarify.isPending ? '澄清中…' : 'AI 澄清'}</button>
        </div>
        {err && <p role="alert" style={{ color: 'var(--error)', fontSize: 13, marginTop: 12 }}>{err.message}</p>}
      </div>
    </div>
  );

  const failed = run.state === 'failed';
  const errors = run.verification?.gates?.[0]?.errors || [];
  return (
    <div className="panel">
      <div className="panel-head">
        <h2>澄清结果</h2>
        <span className="faint" style={{ fontSize: 12.5 }}>来自</span>
        <Link className="mono link-accent" to={`/runs/${run.number}`}>{run.number}</Link>
        {failed
          ? <Badge tone="error" size="sm">输出不符合 Schema · {errors.length} 处</Badge>
          : run.state === 'succeeded'
            ? <Badge tone="success" size="sm" glyph={<Check />}>结构校验通过</Badge>
            : <RunBadge state={run.state} size="sm" />}
      </div>
      {failed ? (
        <div className="panel-body">
          <ul className="checks">{errors.map((e, i) =>
            <li key={i}><span className="mono">{e.loc.join('.') || '(根)'}</span><span>{e.msg}</span></li>)}</ul>
        </div>
      ) : out && (
        <div className="panel-body">
          <p className="sec-title">用户故事</p>
          <p style={{ margin: '0 0 16px' }}>{out.user_story}</p>
          <p className="sec-title">验收标准</p>
          <ul className="checks">{out.acceptance_criteria.map((a, i) => <li key={i}><label>
            <input type="checkbox" checked={ac[i] ?? true}
              onChange={e => setAc(ac.map((v, j) => (j === i ? e.target.checked : v)))} />
            <span className="mono">AC{i + 1}</span><span>{a}</span></label></li>)}</ul>
          <p className="sec-title">任务</p>
          <ul className="checks">{out.tasks.map((t, i) => <li key={i}><label>
            <input type="checkbox" checked={tk[i] ?? true}
              onChange={e => setTk(tk.map((v, j) => (j === i ? e.target.checked : v)))} />
            <span className="mono">T{i + 1}</span><span>{t}</span></label></li>)}</ul>
        </div>
      )}
      {err && <p role="alert" style={{ color: 'var(--error)', margin: '0 16px 12px', fontSize: 13 }}>{err.message}</p>}
      <div className="run-foot">
        <button className="btn" type="button" disabled={clarify.isPending} onClick={() => clarify.mutate()}>
          <ArrowClockwise />重新澄清</button>
        {!failed && out && <button className="btn btn-primary" type="button" disabled={accept.isPending || !ac.some(Boolean)}
          onClick={() => accept.mutate()}><Check />采纳并落库</button>}
      </div>
    </div>
  );
}

const TERMINAL_STATES = new Set(['awaiting_review', 'handed_off', 'succeeded', 'failed', 'cancelled']);

function SpecPanel({ req }: { req: Requirement }) {
  const { project, user } = useWorkbench();
  const qc = useQueryClient();
  const specs = useQuery({ queryKey: ['specs', req.number, user], queryFn: () => api.specs(req.number) });
  const projQ = useQuery({ queryKey: ['project', project, user], queryFn: () => api.project(project) });
  const role = projQ.data?.my_role ?? null;
  const canStart = role === 'developer' || role === 'maintainer' || role === 'owner';
  const start = useMutation({
    mutationFn: () => api.startSpecWorkflow(req.number),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['req', req.number] });
      qc.invalidateQueries({ queryKey: ['specs', req.number] });
      qc.invalidateQueries({ queryKey: ['runs'] });
      toast('规格工作流已发起');
    },
  });
  const running = (req.runs || []).some(x => x.kind === 'workflow' && !TERMINAL_STATES.has(x.state));
  const latest = specs.data?.[0];
  return (
    <div className="panel">
      <div className="panel-head">
        <h2>规格包</h2>
        {latest && <SpecBadge status={latest.status} size="sm" />}
        <span className="ml-auto faint" style={{ fontSize: 12.5 }}>
          {specs.data ? `共 ${specs.data.length} 个版本` : ''}
        </span>
      </div>
      <div className="panel-body">
        {latest ? (
          <dl className="kv">
            <dt>最新版本</dt><dd><Link className="mono link-accent" to={`/specs/${latest.id}`}>v{latest.version}</Link>
              <span className="faint"> · {latest.status === 'confirmed' ? '已确认并锁定' : latest.status === 'superseded' ? '已作废' : '等待确认'}</span></dd>
            <dt>确认人</dt><dd>{latest.confirmed_by ? latest.confirmed_by.name : '—'}</dd>
            <dt>内容哈希</dt><dd className="mono">{latest.content_hash.slice(0, 16)}…</dd>
          </dl>
        ) : (
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>还没有规格包。发起规格工作流后，分析、设计、评审三步依次通过门禁，生成草稿版本。</p>
        )}
        {running && <p className="faint" style={{ margin: '10px 0 0', fontSize: 12.5 }}>规格工作流进行中…</p>}
        {start.error && <p role="alert" style={{ color: 'var(--error)', fontSize: 13, margin: '8px 0 0' }}>{start.error.message}</p>}
      </div>
      <div className="run-foot">
        <button className="btn btn-primary" type="button" disabled={running || start.isPending || !canStart}
          onClick={() => start.mutate()}>
          <Scroll />{start.isPending ? '发起中…' : running ? '规格工作流进行中' : '发起规格工作流'}</button>
      </div>
    </div>
  );
}

export function RequirementDetail() {
  const { id = '' } = useParams();
  const { user } = useWorkbench();
  const q = useQuery({ queryKey: ['req', id, user], queryFn: () => api.requirement(id) });
  const latest = q.data?.runs?.find(r => r.kind === 'clarify');
  const runQ = useQuery({ queryKey: ['run', latest?.id, user], queryFn: () => api.run(latest!.id), enabled: !!latest });
  const codeRuns = useMemo(() => q.data?.runs || [], [q.data]);

  let body;
  if (q.isLoading) body = <Loading />;
  else if (q.error) body = <ErrorView error={q.error} />;
  else {
    const r = q.data!;
    body = (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>{r.title}</h1>
          </div>
          <div className="actions">
            <span className="chip mono">{r.number}</span>
            <ReqBadge status={r.status} />
          </div>
        </div>
        <div className="split">
          <div className="panel">
            <div className="panel-head"><h2>原始需求</h2></div>
            <div className="panel-body">
              <blockquote className="quote">{r.raw_text}</blockquote>
              <dl className="kv">
                <dt>负责人</dt><dd>{r.assignee?.name}</dd>
                <dt>创建人</dt><dd>{r.created_by?.name}</dd>
                <dt>创建时间</dt><dd>{ago(r.created_at)}</dd>
              </dl>

              <p className="sec-title" style={{ marginTop: 18 }}>关联运行</p>
              {codeRuns.length ? <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {codeRuns.map(x => (
                  <Link key={x.id} className="side-item" to={`/runs/${x.number}`}>
                    <span className="mono">{x.number}</span>
                    <span className="faint" style={{ fontSize: 12.5 }}>{KIND_LABEL[x.kind]}</span>
                    <span className="ml-auto"><RunBadge state={x.state} size="sm" /></span>
                  </Link>))}
              </div> : <p className="faint" style={{ margin: 0, fontSize: 13 }}>暂无</p>}

              {r.status === 'clarified' && (
                <Link className="btn btn-soft" style={{ marginTop: 14 }} to={`/runs?new=${r.number}`}>
                  <Code />发起代码运行</Link>
              )}
            </div>
          </div>
          <div className="req-right">
            <ClarPanel req={r} run={runQ.data} />
            <SpecPanel req={r} />
          </div>
        </div>
      </div>
    );
  }
  return <Shell crumbs={['需求', id]}>{body}</Shell>;
}
