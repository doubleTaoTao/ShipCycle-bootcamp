import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowClockwise, CaretRight, LockSimple, SealCheck, Tray } from '@phosphor-icons/react';
import {
  api, type Citation, type SpecContent, type SpecContract, type SpecPackage, type StepAttempt, type WorkflowStep,
} from '../api';
import { Shell, useWorkbench } from '../shell';
import {
  Badge, Empty, ErrorView, Loading, SpecBadge, STEP_LABEL, StepBadge, Tabs, ago, toast, useConfirm,
} from '../ui';

/* ---------- citations ---------- */
export function CitationList({ citations }: { citations: Citation[] }) {
  if (!citations?.length) return <p className="faint" style={{ fontSize: 12.5, margin: 0 }}>无引用</p>;
  return (
    <div className="cite-list">
      {citations.map((c, i) => (c.redacted ? (
        <span key={i} className="cite" data-redacted="true">
          <span className="mono">[{c.ref}]</span> 需要 {c.min_role} 及以上角色查看
        </span>
      ) : (
        <Link key={i} className="cite" to={`/knowledge?doc=${c.document_id}&chunk=${c.chunk_id}`}>
          <span className="mono">[{c.ref}]</span> 《{c.title}》v{c.version} · {c.heading_path}
          <span className="faint mono">（行 {c.line_start}-{c.line_end}）</span>
        </Link>
      )))}
    </div>
  );
}

/* ---------- structured output per step ---------- */
function ContractView({ c }: { c: SpecContract | undefined }) {
  if (!c) return null;
  const rows = [
    ...(c.request?.path_params || []).map(f => ({ where: '路径参数', f })),
    ...(c.request?.query_params || []).map(f => ({ where: '查询参数', f })),
    ...(c.request?.body || []).map(f => ({ where: '请求体', f })),
  ];
  return (
    <div className="contract">
      <div className="contract-head">
        <Badge tone="info" size="sm">{c.method}</Badge>
        <span className="mono">{c.path}</span>
        <span className="muted">{c.summary}</span>
      </div>
      <table className="contract-table">
        <thead><tr><th>位置</th><th>字段</th><th>类型</th><th>必填</th><th>说明</th></tr></thead>
        <tbody>
          {rows.length ? rows.map((r, i) => (
            <tr key={i}><td>{r.where}</td><td className="mono">{r.f.name}</td><td className="mono">{r.f.type}</td>
              <td>{r.f.required ? '是' : '否'}</td><td>{r.f.description}</td></tr>
          )) : <tr><td colSpan={5} className="faint">无请求参数</td></tr>}
          {(c.response?.body || []).map((f, i) => (
            <tr key={`r${i}`}><td>响应 {c.response.status}</td><td className="mono">{f.name}</td>
              <td className="mono">{f.type}</td><td>{f.required ? '是' : '否'}</td><td>{f.description}</td></tr>
          ))}
        </tbody>
      </table>
      <table className="contract-table">
        <thead><tr><th>错误码</th><th>HTTP 状态码</th><th>触发条件</th></tr></thead>
        <tbody>
          {(c.errors || []).map((e, i) => (
            <tr key={i}><td className="mono">{e.code}</td><td className="mono">{e.http_status}</td><td>{e.when}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OutputView({ stepKey, out }: { stepKey: string; out: Record<string, unknown> }) {
  const o = out as {
    user_story?: string; acceptance_criteria?: string[]; open_questions?: string[];
    contract?: SpecContract; tasks?: string[];
    verdict?: string; summary?: string;
    issues?: { severity: string; area: string; description: string; evidence_refs: number[]; suggestion: string }[];
  };
  if (stepKey === 'analyze') {
    return (
      <div className="attempt-output">
        <p style={{ margin: '0 0 10px' }}>{o.user_story}</p>
        <ul className="checks">{(o.acceptance_criteria || []).map((a, i) =>
          <li key={i}><span className="mono">AC{i + 1}</span><span>{a}</span></li>)}</ul>
        {(o.open_questions || []).length > 0 && (
          <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>待确认：{(o.open_questions || []).join('；')}</p>
        )}
      </div>
    );
  }
  if (stepKey === 'design') {
    return (
      <div className="attempt-output">
        <ContractView c={o.contract} />
        <ul className="checks">{(o.tasks || []).map((t, i) =>
          <li key={i}><span className="mono">T{i + 1}</span><span>{t}</span></li>)}</ul>
      </div>
    );
  }
  return (
    <div className="attempt-output">
      <p style={{ margin: '0 0 8px' }}>
        <Badge tone={o.verdict === 'approve' ? 'success' : 'warn'} size="sm">{o.verdict}</Badge>
        <span className="muted" style={{ marginLeft: 8 }}>{o.summary}</span>
      </p>
      {(o.issues || []).length > 0 && (
        <ul className="checks">{(o.issues || []).map((it, i) => (
          <li key={i}>
            <Badge tone={it.severity === 'blocker' ? 'error' : it.severity === 'major' ? 'warn' : 'neutral'} size="sm">
              {it.severity}</Badge>
            <span><b>{it.area}</b>：{it.description}
              {it.suggestion ? `（建议：${it.suggestion}）` : ''}
              {it.evidence_refs?.length ? <span className="mono faint"> 证据 {it.evidence_refs.join('、')}</span> : null}</span>
          </li>))}</ul>
      )}
    </div>
  );
}

function AttemptView({ stepKey, a }: { stepKey: string; a: StepAttempt }) {
  return (
    <div className="attempt">
      <div className="attempt-head">
        <span className="mono">第 {a.attempt} 次尝试</span>
        <StepBadge status={a.status} size="sm" />
        {a.gate && (
          <Badge tone={a.gate.passed ? 'success' : 'error'} size="sm">门禁{a.gate.passed ? '通过' : '未通过'}</Badge>
        )}
        <span className="faint mono ml-auto">{a.prompt_tokens ?? '—'} + {a.completion_tokens ?? '—'} tokens</span>
      </div>
      <p className="sec-title">检索查询</p>
      <p className="attempt-query mono">{a.query}</p>
      <p className="sec-title">证据引用</p>
      <CitationList citations={a.evidence} />
      {a.feedback && (<><p className="sec-title">本轮收到的反馈</p><pre className="diff">{a.feedback}</pre></>)}
      {a.gate && !a.gate.passed && a.gate.errors.length > 0 && (
        <>
          <p className="sec-title">门禁错误</p>
          <ul className="checks">{a.gate.errors.map((e, i) =>
            <li key={i}><span className="mono">{e.loc.join('.') || '整体'}</span><span>{e.msg}</span></li>)}</ul>
        </>
      )}
      {a.output && (<><p className="sec-title">结构化输出</p><OutputView stepKey={stepKey} out={a.output} /></>)}
    </div>
  );
}

export function StepCard({ step }: { step: WorkflowStep }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="step-card">
      <button className="step-card-head" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <CaretRight className={`caret${open ? ' open' : ''}`} />
        <span className="mono faint">{step.seq}</span>
        <b>{STEP_LABEL[step.step_key] || step.step_key}</b>
        <StepBadge status={step.status} size="sm" />
        <span className="faint" style={{ fontSize: 12.5 }}>尝试 {step.attempt_count} 次</span>
      </button>
      {open && (
        <div className="step-card-body">
          {step.attempts.length
            ? step.attempts.map(a => <AttemptView key={a.attempt} stepKey={step.step_key} a={a} />)
            : <p className="faint" style={{ margin: 0 }}>还没有尝试</p>}
        </div>
      )}
    </div>
  );
}

/* ---------- spec package card ---------- */
function SpecContentCard({ sp }: { sp: SpecPackage }) {
  const c: SpecContent | undefined = sp.content;
  if (!c) return null;
  return (
    <div className="panel">
      <div className="panel-head"><h2>规格包</h2>
        <span className="faint mono" style={{ fontSize: 12 }}>v{sp.version}</span></div>
      <div className="panel-body">
        <p className="sec-title">用户故事</p>
        <p style={{ margin: '0 0 16px' }}>{c.user_story}</p>
        <p className="sec-title">验收标准</p>
        <ul className="checks">{c.acceptance_criteria.map((a, i) =>
          <li key={i}><span className="mono">AC{i + 1}</span><span>{a}</span></li>)}</ul>
        <p className="sec-title">接口契约</p>
        <ContractView c={c.contract} />
        <p className="sec-title" style={{ marginTop: 14 }}>任务列表</p>
        <ul className="checks">{c.tasks.map((t, i) =>
          <li key={i}><span className="mono">T{i + 1}</span><span>{t}</span></li>)}</ul>
        <p className="sec-title">评审意见</p>
        <p style={{ margin: '0 0 8px' }}>
          <Badge tone={c.review.verdict === 'approve' ? 'success' : 'warn'} size="sm">{c.review.verdict}</Badge>
          <span className="muted" style={{ marginLeft: 8 }}>{c.review.summary}</span>
        </p>
        {c.review.issues.length ? (
          <ul className="checks">{c.review.issues.map((it, i) => (
            <li key={i}>
              <Badge tone={it.severity === 'blocker' ? 'error' : it.severity === 'major' ? 'warn' : 'neutral'} size="sm">
                {it.severity}</Badge>
              <span><b>{it.area}</b>：{it.description}
                {it.suggestion ? `（建议：${it.suggestion}）` : ''}
                {it.evidence_refs.length ? <span className="mono faint"> 证据 {it.evidence_refs.join('、')}</span> : null}</span>
            </li>))}</ul>
        ) : <p className="faint" style={{ margin: '0 0 12px', fontSize: 13 }}>没有遗留问题</p>}
        {c.open_questions.length > 0 && (
          <>
            <p className="sec-title">待确认问题</p>
            <ul className="checks">{c.open_questions.map((q, i) => <li key={i}><span>{q}</span></li>)}</ul>
          </>
        )}
        <p className="sec-title">依据引用</p>
        <CitationList citations={sp.citations || []} />
      </div>
    </div>
  );
}

/* ---------- spec detail ---------- */
export function SpecDetail() {
  const { id = '' } = useParams();
  const { project, user } = useWorkbench();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const spec = useQuery({ queryKey: ['spec', id, user], queryFn: () => api.spec(id) });
  const runId = spec.data?.workflow_run.id;
  const steps = useQuery({ queryKey: ['runSteps', runId, user], queryFn: () => api.runSteps(runId!), enabled: !!runId });
  const projQ = useQuery({ queryKey: ['project', project, user], queryFn: () => api.project(project) });
  const confirmM = useMutation({
    mutationFn: () => api.confirmSpec(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['spec', id] });
      qc.invalidateQueries({ queryKey: ['specs'] });
      qc.invalidateQueries({ queryKey: ['req'] });
      toast('规格包已锁定');
    },
  });
  const role = projQ.data?.my_role ?? null;
  const canConfirm = role === 'maintainer' || role === 'owner';
  const askConfirm = async (sp: SpecPackage) => {
    const ok = await confirm({
      title: `确认并锁定规格包 v${sp.version}？`, okText: '确认并锁定',
      body: '确认后内容不可修改，同一需求此前的已确认版本会作废，需求状态变为进行中。',
    });
    if (ok) confirmM.mutate();
  };

  let body;
  if (spec.isLoading) body = <Loading />;
  else if (spec.error) body = <ErrorView error={spec.error} />;
  else {
    const sp = spec.data!;
    body = (
      <div className="page">
        <div className="page-head spec-head">
          <div>
            <div className="spec-crumb-line">
              <span className="mono faint">{sp.requirement.number}</span>
              <h1>规格包 v{sp.version}</h1>
              <SpecBadge status={sp.status} />
            </div>
            <p>{sp.requirement.title}</p>
          </div>
          <div className="actions">
            <Link className="btn btn-sm" to={`/requirements/${sp.requirement.number}`}>查看需求</Link>
            <Link className="btn btn-sm" to={`/runs/${sp.workflow_run.number}`}>工作流运行 {sp.workflow_run.number}</Link>
          </div>
        </div>
        <dl className="kv doc-meta spec-meta">
          <dt>内容哈希</dt><dd className="mono">{sp.content_hash}</dd>
          <dt>工作流运行</dt><dd><Link className="mono link-accent" to={`/runs/${sp.workflow_run.number}`}>{sp.workflow_run.number}</Link>
            <span className="faint mono"> · trace {sp.workflow_run.trace_id}</span></dd>
          <dt>创建</dt><dd>{sp.created_by?.name} · {ago(sp.created_at)}</dd>
          <dt>确认</dt><dd>{sp.confirmed_by ? `${sp.confirmed_by.name} · ${ago(sp.confirmed_at)}` : '尚未确认'}</dd>
        </dl>

        <div className={`spec-body${sp.status === 'superseded' ? ' is-superseded' : ''}`}>
          <div className="panel">
            <div className="panel-head"><h2>工作流步骤</h2>
              <span className="faint" style={{ fontSize: 12.5 }}>分析 → 设计 → 评审；每次尝试都保留查询、证据与门禁结果</span>
              <button className="btn btn-icon btn-ghost ml-auto" type="button" aria-label="刷新步骤" data-tip="刷新步骤"
                onClick={() => steps.refetch()}><ArrowClockwise /></button></div>
            <div className="panel-body timeline">
              {(steps.data || []).map(st => <StepCard key={st.step_key} step={st} />)}
              {steps.isLoading && <p className="faint">加载步骤…</p>}
              {steps.data && !steps.data.length && <p className="faint">这个运行没有工作流步骤</p>}
            </div>
          </div>
          <SpecContentCard sp={sp} />
        </div>

        {sp.status === 'draft' && (
          <div className="panel spec-confirm">
            <div className="panel-body spec-confirm-body">
              <div>
                <b>确认并锁定</b>
                <p className="faint" style={{ margin: '4px 0 0', fontSize: 12.5 }}>
                  {canConfirm ? '确认后规格包锁定，内容与哈希不可再改；同需求的旧版本会作废。' : '需要 maintainer 及以上角色'}
                </p>
              </div>
              <button className="btn btn-primary ml-auto" type="button" disabled={!canConfirm || confirmM.isPending}
                onClick={() => askConfirm(sp)}><SealCheck />{confirmM.isPending ? '确认中…' : '确认并锁定'}</button>
            </div>
            {confirmM.error && <p role="alert" className="kb-error" style={{ margin: '0 16px 12px' }}>{confirmM.error.message}</p>}
          </div>
        )}
        {sp.status === 'superseded' && (
          <div className="panel spec-confirm"><div className="panel-body spec-confirm-body">
            <span className="muted"><LockSimple /> 已作废：同一需求有更新的已确认版本</span>
          </div></div>
        )}
        {sp.status === 'confirmed' && (
          <div className="panel spec-confirm"><div className="panel-body spec-confirm-body">
            <span className="muted"><SealCheck /> 已由 {sp.confirmed_by?.name} 于 {ago(sp.confirmed_at)} 确认并锁定</span>
          </div></div>
        )}
      </div>
    );
  }
  return <Shell crumbs={['规格', '规格包']}>{body}</Shell>;
}

/* ---------- spec list ---------- */
const FILTERS: [string, string][] = [['all', '全部'], ['draft', '草稿'], ['confirmed', '已确认'], ['superseded', '已作废']];

export function SpecList() {
  const { project, user } = useWorkbench();
  const [tab, setTab] = useState('all');
  const reqs = useQuery({ queryKey: ['reqs', project, user], queryFn: () => api.requirements(project) });
  const specQueries = useQueries({
    queries: (reqs.data || []).map(r => ({
      queryKey: ['specs', r.number, user], queryFn: () => api.specs(r.number),
    })),
  });
  const all = specQueries.flatMap(q => q.data || []).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const shown = all.filter(s => tab === 'all' || s.status === tab);
  const count = (k: string) => (k === 'all' ? all.length : all.filter(s => s.status === k).length);

  const side = (
    <div>
      <div className="side-head"><h2>规格包</h2></div>
      {FILTERS.map(([k, l]) => (
        <button key={k} type="button" className={`side-item${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>
          <span className="lbl">{l}</span><span className="mono faint ml-auto">{count(k)}</span>
        </button>
      ))}
      <p className="side-note">在需求详情页发起规格工作流，通过门禁后在这里生成草稿版本。</p>
    </div>
  );

  let body;
  if (reqs.isLoading) body = <Loading />;
  else if (reqs.error) body = <ErrorView error={reqs.error} />;
  else body = (
    <div className="page">
      <div className="page-head">
        <div><h1>规格包</h1><p>{project} · 分析 → 设计 → 评审 生成的版本化规格；maintainer 确认后锁定</p></div>
        <div className="actions">
          <button className="btn btn-icon" type="button" aria-label="刷新" data-tip="刷新"
            onClick={() => { reqs.refetch(); specQueries.forEach(q => q.refetch()); }}><ArrowClockwise /></button>
        </div>
      </div>
      <div className="panel">
        <div className="panel-head" style={{ padding: '10px 12px' }}>
          <Tabs value={tab} onChange={setTab}
            items={FILTERS.map(([k, l]) => ({ key: k, label: l, count: count(k) }))} />
        </div>
        <div className="rows">
          {shown.length ? shown.map(sp => (
            <Link key={sp.id} className="row row--specs" to={`/specs/${sp.id}`}>
              <span className="mono faint">v{sp.version}</span>
              <span className="t1">{sp.requirement.title}</span>
              <span className="mono faint">{sp.requirement.number}</span>
              <SpecBadge status={sp.status} size="sm" />
              <span className="t2">{sp.confirmed_by ? `确认人 ${sp.confirmed_by.name}` : sp.created_by ? `创建人 ${sp.created_by.name}` : '—'}</span>
              <span className="faint" style={{ fontSize: 12.5 }}>{ago(sp.created_at)}</span>
            </Link>)) : (
            <Empty icon={<Tray />} title="这里还没有规格包">到需求详情页发起一次规格工作流</Empty>
          )}
        </div>
        <div className="panel-foot">共 {shown.length} 个规格包</div>
      </div>
    </div>
  );
  return <Shell crumbs={['规格']} side={side}>{body}</Shell>;
}
