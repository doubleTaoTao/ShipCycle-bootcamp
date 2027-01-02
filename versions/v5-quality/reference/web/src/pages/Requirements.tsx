import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowClockwise, ArrowRight, Check, CheckSquareOffset, Code, LockSimple, MagicWand, Scroll, SealCheck, X,
} from '@phosphor-icons/react';
import { api, type Requirement, type Run, type SpecPackage } from '../api';
import { Shell, useWorkbench } from '../shell';
import {
  Badge, DeliveryPath, ErrorView, KIND_LABEL, LIVE_STATES, Loading, Modal, NextBadge, RunBadge, SpecBadge, ago, nextTone, toast,
} from '../ui';

function ClarPanel({ req, run }: { req: Requirement; run: Run | undefined }) {
  const qc = useQueryClient();
  const out = run?.output as { user_story: string; acceptance_criteria: string[]; tasks: string[] } | undefined;
  const [ac, setAc] = useState<boolean[]>([]);
  const [tk, setTk] = useState<boolean[]>([]);
  useEffect(() => { if (out) { setAc(out.acceptance_criteria.map(() => true)); setTk(out.tasks.map(() => true)); } }, [run?.id]); // eslint-disable-line
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['req', req.number] });
    qc.invalidateQueries({ queryKey: ['reqs'] });
    qc.invalidateQueries({ queryKey: ['board'] });
    qc.invalidateQueries({ queryKey: ['projects'] });
  };
  const clarify = useMutation({ mutationFn: () => api.clarify(req.number), onSuccess: () => { refresh(); toast('已发起 AI 澄清'); } });
  const accept = useMutation({
    mutationFn: () => api.accept(req.number, ac.flatMap((v, i) => (v ? [i] : [])), tk.flatMap((v, i) => (v ? [i] : []))),
    onSuccess: () => { refresh(); toast('已采纳澄清结果'); },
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
          <button className="btn btn-soft" type="button" disabled={clarify.isPending} onClick={() => clarify.mutate()}>
            <MagicWand />{clarify.isPending ? '澄清中…' : 'AI 澄清'}</button>
        </div>
        {err && <p role="alert" style={{ color: 'var(--error)', fontSize: 13, marginTop: 12 }}>{err.message}</p>}
      </div>
    </div>
  );

  const failed = run.state === 'failed';
  const errors = run.verification?.gates?.[0]?.errors || [];
  return (
    <div className="panel" id="clarify-panel">
      <div className="panel-head">
        <h2>澄清结果</h2>
        <span className="faint" style={{ fontSize: 12.5 }}>来自</span>
        <Link className="mono link-accent" to={`/runs/${run.number}`}>{run.number}</Link>
        {failed
          ? <Badge tone="error" size="sm">输出不符合 Schema · {errors.length} 处</Badge>
          : run.state === 'awaiting_review' || run.state === 'succeeded'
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
          <p className="sec-title">验收标准（勾选保留项）</p>
          <ul className="checks">{out.acceptance_criteria.map((a, i) => <li key={i}><label>
            <input type="checkbox" checked={ac[i] ?? true}
              onChange={e => setAc(ac.map((v, j) => (j === i ? e.target.checked : v)))} />
            <span className="mono">AC{i + 1}</span><span>{a}</span></label></li>)}</ul>
          <p className="sec-title">任务（勾选保留项）</p>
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
        {!failed && out && <button id="accept-btn" className="btn btn-soft" type="button" disabled={accept.isPending || !ac.some(Boolean)}
          onClick={() => accept.mutate()}><Check />采纳并落库</button>}
      </div>
    </div>
  );
}

function SpecPanel({ req, specs }: { req: Requirement; specs: SpecPackage[] | undefined }) {
  const { project, user } = useWorkbench();
  const qc = useQueryClient();
  const projQ = useQuery({ queryKey: ['project', project, user], queryFn: () => api.project(project) });
  const role = projQ.data?.my_role ?? null;
  const canStart = role === 'developer' || role === 'maintainer' || role === 'owner';
  const start = useMutation({
    mutationFn: () => api.startSpecWorkflow(req.number),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['req', req.number] });
      qc.invalidateQueries({ queryKey: ['specs', req.number] });
      qc.invalidateQueries({ queryKey: ['runs'] });
      qc.invalidateQueries({ queryKey: ['board'] });
      toast('规格工作流已发起');
    },
  });
  const running = (req.runs || []).some(x => x.kind === 'workflow' && (LIVE_STATES.has(x.state) || x.state === 'awaiting_review'));
  const latest = specs?.[0];
  return (
    <div className="panel">
      <div className="panel-head">
        <h2>规格包</h2>
        {latest && <SpecBadge status={latest.status} size="sm" />}
        <span className="ml-auto faint" style={{ fontSize: 12.5 }}>
          {specs ? `共 ${specs.length} 个版本` : ''}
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
        <button className="btn btn-soft" type="button" disabled={running || start.isPending || !canStart}
          onClick={() => start.mutate()}>
          <Scroll />{start.isPending ? '发起中…' : running ? '规格工作流进行中' : '发起规格工作流'}</button>
      </div>
    </div>
  );
}

function CodeTaskPanel({ req, specs }: { req: Requirement; specs: SpecPackage[] | undefined }) {
  const nav = useNavigate();
  const [modalOpen, setModalOpen] = useState(false);
  const [runner, setRunner] = useState<'harness' | 'cli-dsh' | 'cli-codex'>('harness');
  const [modalError, setModalError] = useState('');

  const hasConfirmed = (specs || []).some(sp => sp.status === 'confirmed');
  const activeCode = (req.runs || []).some(x => x.kind === 'code' && LIVE_STATES.has(x.state));
  const isActive = req.status === 'active';

  const disabled = !isActive || !hasConfirmed || activeCode;
  const disabledReason = !isActive ? '' : activeCode ? '已有进行中的代码任务' : !hasConfirmed ? '需先确认规格包' : '';

  const submit = useMutation({
    mutationFn: () => api.createCodeTask(req.number, runner),
    onSuccess: (data) => { setModalOpen(false); nav(`/runs/${data.run.number}`); },
    onError: (e: Error) => setModalError(e.message),
  });

  return (
    <div className="panel">
      <div className="panel-head"><h2>代码任务</h2></div>
      <div className="panel-body">
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>
          基于已确认的规格包自动生成代码，提交后可查看变更与 CI 状态。
        </p>
      </div>
      <div className="run-foot">
        <button className="btn btn-soft" type="button" disabled={disabled}
          data-tip={disabledReason || undefined}
          onClick={() => { setModalError(''); setModalOpen(true); }}>
          <Code />创建代码任务
        </button>
        {disabledReason && <span className="faint" style={{ fontSize: 12.5 }}>{disabledReason}</span>}
      </div>
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} labelledBy="code-task-modal-title">
        <form onSubmit={e => { e.preventDefault(); submit.mutate(); }} noValidate>
          <div className="modal-head">
            <div className="grow">
              <h2 id="code-task-modal-title">创建代码任务</h2>
              <p>选择执行器，系统将根据已确认规格包自动生成代码</p>
            </div>
            <button className="icon-btn" type="button" aria-label="关闭" onClick={() => setModalOpen(false)}><X /></button>
          </div>
          <div className="modal-body">
            <div className="field">
              <span>执行器</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
                {(['harness', 'cli-dsh', 'cli-codex'] as const).map(opt => (
                  <label key={opt} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 'var(--r-block)', border: `1px solid ${runner === opt ? 'var(--accent)' : 'var(--border)'}`, background: runner === opt ? 'var(--accent-soft)' : 'var(--surface)', cursor: 'pointer', transition: 'border-color var(--dur), background var(--dur)' }}>
                    <input type="radio" name="runner" value={opt} checked={runner === opt}
                      onChange={() => setRunner(opt)} style={{ accentColor: 'var(--accent)' }} />
                    <span className="mono" style={{ fontSize: 13, fontWeight: 600 }}>{opt}</span>
                    {opt === 'harness' && <span className="faint" style={{ fontSize: 12 }}>默认</span>}
                  </label>
                ))}
              </div>
            </div>
            {modalError && <p className="form-error" role="alert">{modalError}</p>}
          </div>
          <div className="modal-foot">
            <button className="btn" type="button" onClick={() => setModalOpen(false)}>取消</button>
            <button className="btn btn-primary" type="submit" disabled={submit.isPending}>
              <Code />{submit.isPending ? '创建中…' : '创建代码任务'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function RequirementDetail() {
  const { id = '' } = useParams();
  const { user } = useWorkbench();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['req', id, user], queryFn: () => api.requirement(id) });
  const reqNumber = q.data?.number || id;
  const specsQ = useQuery({ queryKey: ['specs', reqNumber, user], queryFn: () => api.specs(reqNumber), enabled: !!q.data });
  const latest = q.data?.runs?.find(r => r.kind === 'clarify');
  const runQ = useQuery({ queryKey: ['run', latest?.id, user], queryFn: () => api.run(latest!.id), enabled: !!latest });
  const codeRuns = useMemo(() => q.data?.runs || [], [q.data]);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['req', id] });
    qc.invalidateQueries({ queryKey: ['board'] });
    qc.invalidateQueries({ queryKey: ['projects'] });
  };
  const clarify = useMutation({ mutationFn: () => api.clarify(reqNumber), onSuccess: () => { refresh(); toast('已发起 AI 澄清'); } });
  const workflow = useMutation({
    mutationFn: () => api.startSpecWorkflow(reqNumber),
    onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: ['specs', reqNumber] }); toast('已发起规格工作流'); },
  });

  let body;
  if (q.isLoading) body = <Loading />;
  else if (q.error) body = <ErrorView error={q.error} />;
  else {
    const r = q.data!;
    const board = r.board;
    const next = board?.next;
    const pending = clarify.isPending || workflow.isPending;
    const err = (clarify.error || workflow.error) as Error | null;
    const action = (() => {
      if (!next) return null;
      const latestSpec = specsQ.data?.[0];
      const mk = (label: string, icon: ReactNode, run: () => void) => ({ label, icon, run });
      switch (next.code) {
        case 'clarify': case 'retry_clarify':
          return mk(next.code === 'clarify' ? 'AI 澄清' : '重新澄清', <MagicWand />, () => clarify.mutate());
        case 'start_workflow': case 'retry_workflow':
          return mk(next.code === 'start_workflow' ? '发起规格工作流' : '重新发起规格工作流', <Scroll />, () => workflow.mutate());
        case 'accept_clarification':
          return mk('去采纳', <CheckSquareOffset />, () => {
            const el = document.getElementById('accept-btn');
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            (el as HTMLButtonElement | null)?.focus({ preventScroll: true });
          });
        case 'confirm_spec':
          return latestSpec ? mk('查看并确认规格包', <SealCheck />, () => nav(`/specs/${latestSpec.id}`)) : null;
        case 'start_code': case 'retry_code':
          return mk(next.code === 'start_code' ? '发起代码运行' : '重新发起代码运行', <Code />, () => nav(`/runs?new=${r.number}`));
        case 'resolve_handoff': case 'watch_run': case 'review_run': {
          const target = (r.runs || []).find(x => x.state === 'handed_off') || codeRuns[0];
          const handoffLabel = target?.kind === 'workflow' ? '去处理规格' : target?.kind === 'code' ? '去处理代码' : target?.kind === 'clarify' ? '去处理澄清' : '去处理';
          return target ? mk(next.code === 'resolve_handoff' ? handoffLabel : '查看运行', <ArrowRight />, () => nav(`/runs/${target.number}`)) : null;
        }
        default:
          return null;
      }
    })();
    const disabled = !next?.actionable || pending;
    body = (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>{r.title}</h1>
          </div>
          <div className="actions">
            <span className="chip mono">{r.number}</span>
            {next && <NextBadge next={next} />}
          </div>
        </div>
        {board && next && (
          <>
            <DeliveryPath phase={board.phase} next={next} layout="horizontal" />
            <div className="stepbar" style={{ '--tone': `var(--${nextTone(next.tone)})` } as React.CSSProperties}>
              <span>第 {board.phase + 1}/8 步 · {next.label}</span>
              <span className="track"><span className="fill" style={{ width: `${Math.round((board.phase / 7) * 100)}%` }} /></span>
            </div>
            <div className="nextbar" style={{ '--tone': `var(--${nextTone(next.tone)})` } as React.CSSProperties}>
              <div className="grow"><b>下一步：{next.label}</b><small>{next.hint}</small></div>
              {action && (
                <button className="btn btn-primary" type="button" disabled={disabled} onClick={action.run}>
                  {pending ? <ArrowClockwise /> : action.icon}{pending ? '发起中…' : action.label}
                </button>
              )}
              {!next.actionable && next.min_role !== 'viewer' && <p className="why"><LockSimple />需要 {next.min_role} 及以上角色</p>}
            </div>
            {err && <p role="alert" className="form-error" style={{ margin: '-8px 4px 12px' }}>{err.message}</p>}
          </>
        )}
        <div className="split">
          <div className="panel">
            <div className="panel-head"><h2>原始需求</h2></div>
            <div className="panel-body">
              <blockquote className="quote">{r.raw_text}</blockquote>
              <dl className="kv">
                <dt>负责人</dt><dd>{r.assignee?.name || '未分配'}</dd>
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
            </div>
          </div>
          <div className="req-right">
            <ClarPanel req={r} run={runQ.data} />
            <SpecPanel req={r} specs={specsQ.data} />
            <CodeTaskPanel req={r} specs={specsQ.data} />
          </div>
        </div>
      </div>
    );
  }
  return <Shell crumbs={['需求', id]}>{body}</Shell>;
}
