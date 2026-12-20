import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CaretRight, Check, CircleNotch, Cpu, HandPalm, ShieldCheck, Tray, Wrench, X } from '@phosphor-icons/react';
import { api, streamRunEvents, type Cycle, type ModelCall, type Run, type ToolCall } from '../api';
import { Shell, useWorkbench } from '../shell';
import { StepCard } from './Specs';
import {
  Badge, ErrorView, KIND_LABEL, LIVE_STATES, Loading, RunBadge, Tokens, duration, useConfirm,
} from '../ui';

type Step = { label: string; s: 'done' | 'fail' | 'current'; why?: string };
const STEP_ICON = { done: <Check />, fail: <X />, current: <CircleNotch /> };
const DECISION_LABEL: Record<string, string> = { review: '待评审', repair: '进入修复', handoff: '转人工' };

function chainOf(cycles: Cycle[], live: boolean): Step[] {
  const out: Step[] = [{ label: '就绪', s: 'done' }];
  cycles.forEach((c, i) => {
    const last = i === cycles.length - 1;
    const running = !!live && last && !c.verify_result;
    out.push({
      label: `执行`, s: running ? 'current' : (c.harness_stop === 'completed' || !c.harness_stop) ? 'done' : 'fail',
      why: c.harness_stop && c.harness_stop !== 'completed' ? `停止：${c.harness_stop}` : undefined,
    });
    if (!c.verify_result) {
      if (running) out.push({ label: '验证', s: 'current', why: '验证进行中' });
      return;
    }
    const failed = c.verify_result.gates.find(g => g.status === 'fail');
    out.push({ label: '验证', s: failed ? 'fail' : 'done', why: failed ? `${failed.name} 未通过` : '三关通过' });
    if (c.decision === 'repair') out.push({ label: '反馈', s: 'done' }, { label: '修复', s: 'done', why: c.reason || undefined });
    if (c.decision === 'review') out.push({ label: '待评审', s: 'done' });
    if (c.decision === 'handoff') out.push({ label: '转人工', s: 'fail', why: c.reason || undefined });
  });
  return out;
}

function CycleView({ c, models, tools }: { c: Cycle; models: ModelCall[]; tools: ToolCall[] }) {
  const rows = [...models.map(m => ({ r: m.round, k: 0, m })), ...tools.map(t => ({ r: t.round, k: 1, t }))]
    .sort((a, b) => a.r - b.r || a.k - b.k);
  const gates = c.verify_result?.gates || [];
  const stop = c.harness_stop || '进行中';
  return (<>
    <details className="fold" open>
      <summary><CaretRight className="caret" />工具调用循环（Harness 层）
        <span className="fold-note"><span className="mono">{c.rounds}</span> 轮 · 停止：{stop}</span></summary>
      {rows.length ? rows.map((x, i) => 'm' in x && x.m ? (
        <div key={i} className="loop-row">
          <span className="mono faint">{x.r}</span>
          <span className="chip"><Cpu />model</span>
          <span className="res">{x.m.model}{x.m.error ? ` · ${x.m.error}` : ''}</span>
          <Tokens v={x.m.prompt_tokens == null ? null : x.m.prompt_tokens + (x.m.completion_tokens || 0)} />
          <span className="mono faint">{x.m.latency_ms}ms</span>
        </div>
      ) : 't' in x && x.t ? (
        <div key={i} className="loop-row">
          <span className="mono faint">{x.r}</span>
          <span className="chip"><Wrench />tool</span>
          <span className="res"><span className="mono">{x.t.name}</span> <span className="faint mono">{x.t.result_summary}</span></span>
          {x.t.status === 'denied' ? <Badge tone="error" size="sm" glyph={<X />}>拦截</Badge>
            : x.t.status === 'error' ? <Badge tone="warn" size="sm">出错</Badge>
              : <Badge tone="success" size="sm" glyph={<ShieldCheck />}>白名单</Badge>}
          <span className="mono faint">{x.t.duration_ms}ms</span>
        </div>
      ) : null) : <div className="fold-body faint">本轮还没有模型或工具调用</div>}
    </details>

    <details className="fold" open>
      <summary><CaretRight className="caret" />三关验证</summary>
      <div className="gates">{gates.length ? gates.map((g, i) => (
        <Badge key={i} tone={g.status === 'pass' ? 'success' : 'error'} size="sm"
          glyph={g.status === 'pass' ? <Check /> : <X />}>{i + 1} {g.name}</Badge>))
        : <Badge tone="info" size="sm" glyph="lamp">等待验证</Badge>}</div>
      {gates.filter(g => g.status === 'fail' && g.detail).map((g, i) => <pre key={i} className="diff">{g.detail}</pre>)}
    </details>

    <details className="fold" open>
      <summary><CaretRight className="caret" />循环决策</summary>
      <div className="decision">
        {c.decision
          ? <><Badge tone={c.decision === 'review' ? 'accent' : 'warn'} size="sm">决策：{DECISION_LABEL[c.decision] || c.decision}</Badge><span className="muted">{c.reason}</span></>
          : <Badge tone="info" size="sm" glyph="lamp">进行中</Badge>}
      </div>
    </details>

    {c.input.feedback && (
      <details className="fold">
        <summary><CaretRight className="caret" />本轮收到的反馈</summary>
        <pre className="diff">{c.input.feedback}</pre>
      </details>
    )}

    <details className="fold">
      <summary><CaretRight className="caret" />代码差异
        <span className="fold-note">{c.diff ? `${c.diff.split('\n').length} 行` : '无改动'}</span></summary>
      <pre className="diff">{(c.diff || '（无改动）').split('\n').map((l, i) =>
        <span key={i} className={l.startsWith('+') && !l.startsWith('+++') ? 'a' : l.startsWith('-') && !l.startsWith('---') ? 'd' : ''}>{l + '\n'}</span>)}</pre>
    </details>
  </>);
}

function WorkflowSteps({ runId }: { runId: string }) {
  const { user } = useWorkbench();
  const q = useQuery({ queryKey: ['runSteps', runId, user], queryFn: () => api.runSteps(runId) });
  if (q.isLoading) return <div className="panel-body faint" style={{ borderTop: '1px solid var(--border-soft)' }}>加载步骤…</div>;
  if (q.error) return <div className="panel-body"><ErrorView error={q.error} /></div>;
  const steps = q.data || [];
  return (
    <div className="panel-body timeline" style={{ borderTop: '1px solid var(--border-soft)' }}>
      {steps.length ? steps.map(st => <StepCard key={st.step_key} step={st} />)
        : <p className="faint" style={{ margin: 0 }}>没有步骤记录</p>}
    </div>
  );
}

function Artifact({ run }: { run: Run }) {
  const out = run.output as Record<string, unknown> | null | undefined;
  if (!out) return <p className="faint" style={{ margin: 0 }}>这次运行还没有产物。</p>;
  if (run.kind === 'code') {
    return (
      <>
        <p style={{ margin: 0 }}>{String(out.summary || '')}</p>
        <pre className="diff" style={{ border: '1px solid var(--border-soft)', borderRadius: 'var(--r-block)' }}>
          {String(out.diff || '（无改动）')}</pre>
      </>
    );
  }
  if (run.kind === 'workflow') {
    return (
      <>
        <dl className="kv">
          <dt>规格包版本</dt><dd className="mono">v{String(out.spec_version ?? '—')}</dd>
          <dt>内容哈希</dt><dd className="mono" style={{ wordBreak: 'break-all' }}>{String(out.content_hash ?? '—')}</dd>
        </dl>
        {out.spec_id ? (
          <Link className="btn btn-sm btn-primary" to={`/specs/${String(out.spec_id)}`} style={{ width: 'fit-content' }}>
            打开规格包</Link>
        ) : null}
      </>
    );
  }
  return <pre className="diff">{JSON.stringify(out, null, 2)}</pre>;
}

export function RunDetail() {
  const { id = '' } = useParams();
  const { user } = useWorkbench();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const run = useQuery({ queryKey: ['run', id, user], queryFn: () => api.run(id) });
  const rid = run.data?.id;
  const cycles = useQuery({ queryKey: ['cycles', rid], queryFn: () => api.cycles(rid!), enabled: !!rid });
  const models = useQuery({ queryKey: ['mcalls', rid], queryFn: () => api.modelCalls(rid!), enabled: !!rid });
  const tools = useQuery({ queryKey: ['tcalls', rid], queryFn: () => api.toolCalls(rid!), enabled: !!rid });
  const live = !!run.data && LIVE_STATES.has(run.data.state);
  useEffect(() => {
    if (!rid || !live) return;
    return streamRunEvents(rid, () => {
      for (const k of ['run', 'cycles', 'mcalls', 'tcalls', 'runs']) qc.invalidateQueries({ queryKey: [k] });
    });
  }, [rid, live, qc]);
  const [sel, setSel] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const act = useMutation({
    mutationFn: (a: 'handoff' | 'cancel') => (a === 'handoff' ? api.handoff(rid!) : api.cancel(rid!)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['run'] }),
  });

  const askCancel = async () => {
    const ok = await confirm({
      title: '取消这次运行？', danger: true, okText: '取消运行', cancelText: '继续执行',
      body: '正在执行的一轮会立即终止，已产生的调用记录和代码差异都会保留。取消后这个运行不能再接着跑。',
    });
    if (ok) act.mutate('cancel');
  };
  const askHandoff = async () => {
    const ok = await confirm({
      title: '转人工处理？', okText: '转人工',
      body: '运行会停在「已转人工」，由人接手。之后可以在运行详情里恢复执行，恢复会新开一轮循环。',
    });
    if (ok) act.mutate('handoff');
  };

  let body;
  if (run.isLoading) body = <Loading />;
  else if (run.error) body = <ErrorView error={run.error} />;
  else {
    const r = run.data!;
    const cs = cycles.data || [];
    const cur = sel ?? cs[cs.length - 1]?.seq;
    const c = cs.find(x => x.seq === cur);
    const head = (
      <div className="run-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="mono faint">{r.number}</span>
          <h1>{r.title}</h1>
          <RunBadge state={r.state} />
          <span className="ml-auto muted" style={{ fontSize: 13 }}>责任人 {r.responsible?.name}</span>
          <button className="btn btn-sm" type="button" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(v => !v)}>
            <Tray />产物</button>
        </div>
        <div className="run-meta">
          <span>{KIND_LABEL[r.kind]}</span>
          {r.requirement && <Link className="mono link-accent" to={`/requirements/${r.requirement.number}`}>{r.requirement.number}</Link>}
          <span>Runner <span className="mono">{r.runner}</span></span>
          <span>发起人 {r.initiator?.name}</span>
          <span>耗时 <span className="mono">{duration(r.started_at, r.finished_at)}</span></span>
          <span>Token <Tokens v={r.prompt_tokens == null ? null : r.prompt_tokens + (r.completion_tokens || 0)} /></span>
          <span data-tip={r.trace_id} style={{ cursor: 'help' }}>trace <span className="mono">{r.trace_id.slice(0, 4)}…{r.trace_id.slice(-4)}</span></span>
          {r.kind === 'code' && <span>修复 <span className="mono">{Math.max(0, r.cycle_count - 1)}/{r.max_repairs}</span></span>}
        </div>
        {r.stop_reason && <div className="muted" style={{ fontSize: 13 }}>停止原因：{r.stop_reason}</div>}
      </div>
    );
    body = (
      <div className="page"><div className="panel">
        {head}
        {r.kind === 'workflow' ? (
          <WorkflowSteps runId={r.id} />
        ) : r.kind !== 'code' ? (
          <div className="panel-body muted" style={{ borderTop: '1px solid var(--border-soft)' }}>
            {KIND_LABEL[r.kind]}类运行没有交付循环，只做结构校验：
            {r.verification ? (r.verification.passed ? ' 通过' : ' 未通过') : ' 进行中'}
          </div>
        ) : (<>
          <div className="chain" aria-label="交付循环状态链">{chainOf(cs, live).map((s, i) => (
            <div key={i} className="step" data-s={s.s}>
              <span className="node">{STEP_ICON[s.s]}</span>
              <span className="lb">{s.label}</span>
              {s.why && <span className="why">{s.why}</span>}
            </div>))}</div>
          <div className="cycles">
            <div className="cyc-list">{cs.length ? cs.map(x => (
              <button key={x.seq} type="button" className={`side-item${x.seq === cur ? ' on' : ''}`}
                onClick={() => setSel(x.seq)}>
                <span className="mono">Cycle #{x.seq}</span>
                {!x.decision && live && <span className="lamp ml-auto" style={{ color: 'var(--info)' }} />}
              </button>)) : <p className="faint" style={{ padding: '6px 8px', fontSize: 12.5 }}>还没有循环</p>}
            </div>
            <div className="cyc-detail">
              {c ? <CycleView c={c} models={(models.data || []).filter(m => m.cycle === c.seq)}
                tools={(tools.data || []).filter(t => t.cycle === c.seq)} />
                : <p className="faint">等待第一轮开始…</p>}
            </div>
          </div>
        </>)}
        {live && <div className="run-foot">
          <button className="btn" type="button" disabled={act.isPending} onClick={askHandoff}><HandPalm />转人工</button>
          <button className="btn btn-danger" type="button" disabled={act.isPending} onClick={askCancel}><X />取消运行</button>
        </div>}
        {act.error && <p role="alert" style={{ color: 'var(--error)', margin: '0 18px 12px', fontSize: 13 }}>{act.error.message}</p>}
      </div></div>
    );
  }
  const drawer = drawerOpen && run.data ? (
    <>
      <div className="drawer-head">
        <h2>产物</h2>
        <button className="btn btn-icon btn-ghost ml-auto" type="button" aria-label="关闭产物抽屉"
          onClick={() => setDrawerOpen(false)}><X /></button>
      </div>
      <div className="drawer-body"><Artifact run={run.data} /></div>
    </>
  ) : undefined;
  return <Shell crumbs={['运行', id]} drawer={drawer}>{body}</Shell>;
}
