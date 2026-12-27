import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowClockwise, Books, CaretRight, Check, CircleNotch, Clipboard, Cpu, HandPalm, MagicWand, Play, Scroll, ShieldCheck, Tray, Wrench, X,
} from '@phosphor-icons/react';
import { api, streamRunEvents, type Change, type Cycle, type ModelCall, type Run, type ToolCall } from '../api';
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

function CiBadge({ status }: { status: string | null | undefined }) {
  if (!status) return null;
  const tone = status === 'pass' ? 'success' : status === 'fail' ? 'error' : 'neutral';
  const label = status === 'pass' ? 'CI 通过' : status === 'fail' ? 'CI 失败' : '待 CI';
  return <Badge tone={tone} size="sm">{label}</Badge>;
}

function PatchFile({ filename, patch }: { filename: string; patch: string }) {
  const [open, setOpen] = useState(false);
  const lines = patch.split('\n');
  return (
    <details className="fold" open={open} onToggle={e => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary><CaretRight className="caret" /><span className="mono">{filename}</span></summary>
      <pre className="diff">
        {lines.map((l, i) =>
          <span key={i} className={l.startsWith('+') && !l.startsWith('+++') ? 'a' : l.startsWith('-') && !l.startsWith('---') ? 'd' : ''}>{l + '\n'}</span>
        )}
      </pre>
    </details>
  );
}

function parsePatchFiles(patch: string): { filename: string; patch: string }[] {
  const parts = patch.split(/(?=^diff --git )/m);
  return parts.filter(Boolean).map(block => {
    const m = block.match(/^\+\+\+ b\/(.+)$/m) || block.match(/^diff --git a\/.+ b\/(.+)$/m);
    return { filename: m ? m[1].trim() : '(unknown)', patch: block };
  });
}

function ChangeView({ run }: { run: Run }) {
  const { user } = useWorkbench();
  const q = useQuery({ queryKey: ['changes', run.id, user], queryFn: () => api.runChanges(run.id), enabled: run.kind === 'code' });
  const [copied, setCopied] = useState<string | null>(null);

  const copyCmd = (cmd: string) => {
    navigator.clipboard.writeText(cmd).then(() => {
      setCopied(cmd);
      setTimeout(() => setCopied(null), 1800);
    });
  };

  const scope = (run.input?.scope as { allowed_paths?: string[] } | undefined) ?? {};
  const allowedPaths: string[] = scope.allowed_paths ?? [];
  const reverted: string[] = (run.verification as Record<string, unknown> | null)?.boundary_reverted as string[] ?? [];

  if (q.isLoading) return <div className="panel-body faint" style={{ borderTop: '1px solid var(--border-soft)' }}>加载变更…</div>;

  const changes = q.data || [];

  return (
    <div style={{ borderTop: '1px solid var(--border-soft)' }}>
      <div className="panel-head" style={{ padding: '10px 16px 8px' }}>
        <h2>变更</h2>
        <CiBadge status={run.ci_status} />
      </div>

      {changes.length === 0 ? (
        <div className="panel-body faint">本次运行还没有提交</div>
      ) : changes.map((c: Change, ci: number) => (
        <div key={ci} style={{ borderTop: ci > 0 ? '1px solid var(--border-soft)' : undefined, padding: '12px 16px' }}>
          {/* Affected files */}
          {allowedPaths.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <p className="sec-title" style={{ marginBottom: 6 }}>影响文件</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {[...new Set([...allowedPaths, ...reverted])].map(f => {
                  const isReverted = reverted.includes(f);
                  return (
                    <span key={f} className="mono" style={{ fontSize: 12.5, color: isReverted ? 'var(--warn)' : 'var(--fg-2)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      {f}
                      {isReverted && <span style={{ fontSize: 11, fontFamily: 'var(--font)', fontWeight: 600, color: 'var(--warn)', background: 'color-mix(in srgb,var(--warn) 12%,var(--surface))', borderRadius: 4, padding: '1px 5px' }}>已回滚</span>}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Per-file diff */}
          {c.patch && (
            <div style={{ marginBottom: 12 }}>
              <p className="sec-title" style={{ marginBottom: 6 }}>文件差异</p>
              {parsePatchFiles(c.patch).map(({ filename, patch }, fi) => (
                <PatchFile key={fi} filename={filename} patch={patch} />
              ))}
            </div>
          )}

          {/* Rollback card */}
          <div style={{ padding: '12px 14px', borderRadius: 'var(--r-block)', border: '1px solid var(--border-soft)', background: 'var(--surface-raised, var(--soft))', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <dl className="kv" style={{ margin: 0 }}>
              <dt>Commit</dt><dd><span className="mono">{c.commit_hash}</span></dd>
              <dt>分支</dt><dd><span className="mono">{c.branch}</span></dd>
              <dt>PR</dt><dd>
                {c.pr_url
                  ? c.pr_url.startsWith('fake://')
                    ? <span className="mono faint" style={{ fontSize: 12 }}>{c.pr_url}</span>
                    : <a href={c.pr_url} target="_blank" rel="noopener noreferrer" className="link-accent">{c.pr_url}</a>
                  : <span className="faint">—</span>}
              </dd>
            </dl>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <code className="mono" style={{ flex: 1, fontSize: 12, padding: '6px 10px', borderRadius: 6, background: 'var(--sunken)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.rollback_command}</code>
              <button className="btn btn-sm" type="button" onClick={() => copyCmd(c.rollback_command)} title="复制回滚命令">
                <Clipboard />{copied === c.rollback_command ? <Check /> : null}复制
              </button>
            </div>
          </div>
        </div>
      ))}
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
  const nav = useNavigate();
  const act = useMutation({
    mutationFn: (a: 'handoff' | 'cancel' | 'resume' | 'retry' | 'approve' | 'reject'): Promise<unknown> => (
      a === 'handoff' ? api.handoff(rid!)
        : a === 'resume' ? api.resume(rid!)
          : a === 'retry' ? api.retry(rid!)
            : a === 'approve' ? api.approve(rid!)
              : a === 'reject' ? api.reject(rid!, '工作台评审打回')
                : api.cancel(rid!)),
    onSuccess: (res, a) => {
      for (const k of ['run', 'runs', 'cycles', 'board', 'req', 'reqs']) qc.invalidateQueries({ queryKey: [k] });
      if (a === 'retry') {
        const num = (res as { run?: { number: string } } | undefined)?.run?.number;
        if (num) nav(`/runs/${num}`);
      }
    },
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
  const askApprove = async () => {
    const ok = await confirm({
      title: '批准这次代码运行？', okText: '批准',
      body: '批准后这次运行记为已完成。若关联需求已进入开发，需求会进入已交付。',
    });
    if (ok) act.mutate('approve');
  };
  const askReject = async () => {
    const ok = await confirm({
      title: '打回这次代码运行？', okText: '打回并修复',
      body: '还有修复次数时会带着打回意见再跑一轮；次数用尽则转人工。',
    });
    if (ok) act.mutate('reject');
  };
  const askResume = async (title: string, body: string, okText: string) => {
    const ok = await confirm({ title, body, okText });
    if (ok) act.mutate('resume');
  };
  const askRetry = async (title: string, body: string, okText: string) => {
    const ok = await confirm({ title, body, okText });
    if (ok) act.mutate('retry');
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
          <div id="workflow-steps"><WorkflowSteps runId={r.id} /></div>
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
          <ChangeView run={r} />
        </>)}
        {live && <div className="run-foot">
          <button className="btn" type="button" disabled={act.isPending} onClick={askHandoff}><HandPalm />转人工</button>
          <button className="btn btn-danger" type="button" disabled={act.isPending} onClick={askCancel}><X />取消运行</button>
        </div>}
        {r.state === 'awaiting_review' && <div className="run-foot" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
          <span className="muted" style={{ fontSize: 13, marginRight: 'auto' }}>机器已完成，等待人工决定。</span>
          {r.kind === 'clarify' && r.requirement && (
            <Link className="btn btn-primary" to={`/requirements/${r.requirement.number}`}>去采纳澄清</Link>
          )}
          {r.kind === 'workflow' && (
            <Link className="btn btn-primary" to={typeof r.output?.spec_id === 'string' ? `/specs/${r.output.spec_id}` : '/specs'}>去确认规格包</Link>
          )}
          {r.kind === 'code' && <>
            <button className="btn btn-primary" type="button" disabled={act.isPending} onClick={askApprove}>批准</button>
            <button className="btn" type="button" disabled={act.isPending} onClick={askReject}>打回</button>
          </>}
          <button className="btn btn-danger" type="button" disabled={act.isPending} onClick={askCancel}><X />取消运行</button>
        </div>}
        {r.state === 'handed_off' && <div className="run-foot" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
          <span className="muted" style={{ fontSize: 13, marginRight: 'auto' }}>
            {r.kind === 'workflow'
              ? ((r.stop_reason || '').includes('知识缺口')
                ? '规格工作流因知识缺口停下。补资料后可从失败步骤续跑，已通过的步骤不会重跑。'
                : '规格工作流已停下。先看步骤时间线里未通过的那一步，再决定续跑或重开。')
              : r.kind === 'code'
                ? '代码自动循环已停下。可以带着现有修复次数续跑，或重新发起一次代码运行。'
                : r.kind === 'clarify'
                  ? '澄清未完成，需要人决定是否重新澄清。'
                  : '这次运行已停下，等待人工决定。'}
          </span>
          {r.kind === 'clarify' && (
            <button className="btn btn-primary" type="button" disabled={act.isPending}
              onClick={() => askRetry('重新澄清？', '将按相同输入新建一次澄清运行，本次运行保留为历史。', '重新澄清')}>
              <MagicWand />重新澄清</button>
          )}
          {r.kind === 'workflow' && <>
            <button className="btn btn-primary" type="button" disabled={act.isPending}
              onClick={() => askResume('从失败步骤续跑？', '已通过的步骤不会重跑，将从第一个未通过的步骤继续。', '续跑')}>
              <Play />从失败步骤续跑</button>
            <button className="btn" type="button" disabled={act.isPending}
              onClick={() => askRetry('重新发起规格工作流？', '将按相同输入新建一次工作流，本次运行保留为历史。', '重新发起')}>
              <ArrowClockwise />重新发起工作流</button>
            <button className="btn" type="button" onClick={() => document.getElementById('workflow-steps')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
              <Scroll />查看步骤</button>
            {(r.stop_reason || '').includes('知识缺口') && (
              <Link className="btn" to="/knowledge"><Books />去知识库补资料</Link>
            )}
          </>}
          {r.kind === 'code' && <>
            <button className="btn btn-primary" type="button" disabled={act.isPending}
              onClick={() => askResume('带反馈续跑？', '将新开一轮循环，沿用当前修复次数。', '续跑')}>
              <Play />带反馈续跑</button>
            <button className="btn" type="button" disabled={act.isPending}
              onClick={() => askRetry('重新发起代码运行？', '将按相同输入新建一次代码运行，本次运行保留为历史。', '重新发起')}>
              <ArrowClockwise />重新发起代码运行</button>
          </>}
          <button className="btn btn-danger" type="button" disabled={act.isPending} onClick={askCancel}><X />终止</button>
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
