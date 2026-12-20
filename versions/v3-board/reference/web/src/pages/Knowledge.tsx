import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowClockwise, Check, FloppyDisk, MagnifyingGlass, Plus, Trash, UploadSimple, WarningCircle, X,
} from '@phosphor-icons/react';
import {
  api, type DocInput, type EvalRun, type KnowledgeDoc, type SearchResult,
} from '../api';
import { Shell, useWorkbench } from '../shell';
import {
  Badge, DocBadge, DOC_TYPE_LABEL, Empty, ErrorView, Loading, Select, Tabs, ago, toast, useConfirm,
} from '../ui';

const DOC_TYPES = ['api_spec', 'db_dictionary', 'coding_standard', 'incident', 'other'];
const STATUSES = ['active', 'draft', 'deprecated'];
const ROLES = ['viewer', 'developer', 'maintainer', 'owner'];
const TYPE_FILTER = [{ value: 'all', label: '全部类型' }, ...DOC_TYPES.map(t => ({ value: t, label: DOC_TYPE_LABEL[t] }))];
const STATUS_FILTER = [
  { value: 'all', label: '全部状态' }, { value: 'active', label: '生效' }, { value: 'draft', label: '草案' },
  { value: 'deprecated', label: '已废弃' },
];

const rank = (r: string | null | undefined) => ROLES.indexOf(r || '');
const canEdit = (r: string | null | undefined) => rank(r) >= ROLES.indexOf('developer');
const canManage = (r: string | null | undefined) => rank(r) >= ROLES.indexOf('maintainer');

/* ---------- new document form ---------- */
function NewDocForm({ onClose, onCreated }: { onClose: () => void; onCreated: (d: KnowledgeDoc) => void }) {
  const { project } = useWorkbench();
  const qc = useQueryClient();
  const [form, setForm] = useState<DocInput>({
    slug: '', title: '', doc_type: 'other', version: '1.0', status: 'active', min_role: 'viewer', source_uri: '', content: '',
  });
  const create = useMutation({
    mutationFn: () => api.createDoc(project, form),
    onSuccess: d => {
      qc.invalidateQueries({ queryKey: ['docs', project] });
      toast('文档已入库');
      onCreated(d);
    },
  });
  const readFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setForm(f => ({ ...f, content: String(reader.result || '') }));
    reader.readAsText(file);
  };
  const set = <K extends keyof DocInput>(k: K, v: DocInput[K]) => setForm(f => ({ ...f, [k]: v }));
  return (
    <form className="panel kb-new" onSubmit={e => { e.preventDefault(); if (form.slug && form.title && form.content) create.mutate(); }}>
      <div className="panel-head"><h2>新增文档</h2>
        <button className="btn btn-ghost btn-sm ml-auto" type="button" onClick={onClose}><X />收起</button></div>
      <div className="panel-body kb-form-grid">
        <label><span className="sec-title">Slug</span>
          <input className="input mono" placeholder="refund-rules" value={form.slug} onChange={e => set('slug', e.target.value)} /></label>
        <label><span className="sec-title">标题</span>
          <input className="input" value={form.title} onChange={e => set('title', e.target.value)} /></label>
        <label><span className="sec-title">类型</span>
          <Select label="文档类型" value={form.doc_type} options={DOC_TYPES.map(t => ({ value: t, label: DOC_TYPE_LABEL[t] }))}
            onChange={v => set('doc_type', v)} /></label>
        <label><span className="sec-title">版本</span>
          <input className="input mono" value={form.version} onChange={e => set('version', e.target.value)} /></label>
        <label><span className="sec-title">状态</span>
          <Select label="文档状态" value={form.status || 'active'} options={STATUSES.map(s => ({ value: s, label: s }))}
            onChange={v => set('status', v)} /></label>
        <label><span className="sec-title">最低角色</span>
          <Select label="最低角色" value={form.min_role || 'viewer'} options={ROLES.map(r => ({ value: r, label: r }))}
            onChange={v => set('min_role', v)} /></label>
        <label><span className="sec-title">来源</span>
          <input className="input" placeholder="wiki://pay/..." value={form.source_uri || ''} onChange={e => set('source_uri', e.target.value)} /></label>
        <label className="kb-file"><span className="sec-title">选择 .md 文件读入正文</span>
          <input type="file" accept=".md,text/markdown,text/plain" onChange={e => readFile(e.target.files?.[0])} /></label>
        <label className="kb-wide"><span className="sec-title">正文（Markdown，标题会被切成片段）</span>
          <textarea className="input kb-textarea" value={form.content} onChange={e => set('content', e.target.value)} /></label>
        <div className="kb-wide kb-form-actions">
          <button className="btn btn-primary" type="submit" disabled={create.isPending || !form.slug || !form.title || !form.content}>
            <Plus />{create.isPending ? '入库中…' : '入库'}</button>
          <button className="btn" type="button" onClick={onClose}>取消</button>
          {create.error && <span role="alert" className="kb-error">{create.error.message}</span>}
        </div>
      </div>
    </form>
  );
}

/* ---------- search view ---------- */
function SearchPanel({ onOpen }: { onOpen: (docId: string, chunkId: string) => void }) {
  const { project } = useWorkbench();
  const [q, setQ] = useState('');
  const search = useMutation({ mutationFn: (query: string) => api.searchKnowledge(project, query) });
  const res: SearchResult | undefined = search.data;
  return (
    <div className="panel">
      <form className="kb-searchbar" onSubmit={e => { e.preventDefault(); if (q.trim()) search.mutate(q.trim()); }}>
        <div className="search kb-search-input"><MagnifyingGlass />
          <input className="input" placeholder="例如：退款金额超过可退余额返回什么错误码？" aria-label="检索问题"
            value={q} onChange={e => setQ(e.target.value)} /></div>
        <button className="btn btn-primary" type="submit" disabled={search.isPending || !q.trim()}>
          <MagnifyingGlass />{search.isPending ? '检索中…' : '检索'}</button>
      </form>
      <div className="panel-body">
        {search.error && <p role="alert" className="kb-error">{search.error.message}</p>}
        {!res && !search.isPending && (
          <Empty icon={<MagnifyingGlass />} title="检索企业知识库">输入问题，按语义匹配最相关的片段，并给出可定位的引用</Empty>
        )}
        {res && (
          <div className="kb-results">
            {res.gap && (
              <div className="gap-banner" role="status">
                <WarningCircle />
                <div>
                  <b>知识缺口</b>
                  <span>{res.gap_reason}</span>
                  <span className="faint">建议补充与问题相关的规范、字段口径或故障记录后再试。</span>
                </div>
              </div>
            )}
            {res.results.map(h => (
              <article key={h.chunk_id} className="result-card">
                <header>
                  <span className="mono kb-score">{h.score.toFixed(3)}</span>
                  <b>{h.document.title}</b>
                  <span className="mono faint">v{h.document.version}</span>
                  <span className="faint">{DOC_TYPE_LABEL[h.document.doc_type] || h.document.doc_type}</span>
                  <button className="btn btn-sm ml-auto" type="button" onClick={() => onOpen(h.document.id, h.chunk_id)}>
                    查看原文</button>
                </header>
                <div className="kb-loc"><span className="mono">{h.heading_path}</span>
                  <span className="faint mono">行 {h.line_start}-{h.line_end}</span></div>
                <p className="kb-snippet">{h.content}</p>
              </article>
            ))}
            <p className="faint kb-meta">模型 <span className="mono">{res.embedding_model}</span> · 取前 {res.k} 条 · 阈值 {res.min_score}</p>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- document view ---------- */
function DocPanel({ doc, chunkId, role, onChunkClear, onDeleted }: {
  doc: KnowledgeDoc; chunkId: string | null; role: string | null; onChunkClear: () => void; onDeleted: () => void;
}) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(doc.content || '');
  const chunkRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { setText(doc.content || ''); setEditing(false); }, [doc.id, doc.content]);
  useEffect(() => {
    if (chunkId && chunkRef.current) chunkRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [chunkId, doc.id, doc.chunks]);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['doc', doc.id] });
    qc.invalidateQueries({ queryKey: ['docs'] });
  };
  const save = useMutation({
    mutationFn: () => api.updateDocContent(doc.id, text),
    onSuccess: () => { refresh(); setEditing(false); toast('正文已更新，片段已重建'); },
  });
  const toggle = useMutation({
    mutationFn: () => api.patchDoc(doc.id, { status: doc.status === 'active' ? 'deprecated' : 'active' }),
    onSuccess: () => { refresh(); toast(doc.status === 'active' ? '文档已下线' : '文档已重新生效'); },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteDoc(doc.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['docs'] }); toast('文档已删除'); onDeleted(); },
  });
  const askDelete = async () => {
    const ok = await confirm({
      title: '删除这份文档？', danger: true, okText: '删除', body: `《${doc.title}》及其全部片段会被移除，检索将不再命中它。`,
    });
    if (ok) remove.mutate();
  };
  const err = save.error || toggle.error || remove.error;
  return (
    <div className="panel">
      <div className="panel-head">
        <h2>{doc.title}</h2>
        <DocBadge status={doc.status} />
        {doc.min_role !== 'viewer' && <Badge tone="warn" size="sm">{doc.min_role}+ 可见</Badge>}
        <span className="ml-auto faint mono" style={{ fontSize: 12 }}>{doc.slug}</span>
      </div>
      <div className="panel-body">
        <dl className="kv doc-meta">
          <dt>Slug</dt><dd className="mono">{doc.slug}</dd>
          <dt>类型</dt><dd>{DOC_TYPE_LABEL[doc.doc_type] || doc.doc_type}</dd>
          <dt>版本</dt><dd className="mono">{doc.version}</dd>
          <dt>状态</dt><dd>{doc.status}</dd>
          <dt>最低角色</dt><dd className="mono">{doc.min_role}</dd>
          <dt>来源</dt><dd className="mono">{doc.source_uri || '—'}</dd>
          <dt>片段数</dt><dd className="mono">{doc.chunk_count}</dd>
          <dt>Embedding</dt><dd className="mono">{doc.embedding_model}</dd>
          <dt>内容哈希</dt><dd className="mono">{doc.content_hash.slice(0, 16)}…</dd>
          <dt>更新时间</dt><dd>{ago(doc.updated_at)}</dd>
        </dl>
        <div className="kb-doc-actions">
          {canEdit(role) && !editing && (
            <button className="btn btn-sm" type="button" onClick={() => setEditing(true)}>更新正文</button>
          )}
          {canManage(role) && (
            <button className="btn btn-sm" type="button" disabled={toggle.isPending} onClick={() => toggle.mutate()}>
              {doc.status === 'active' ? '下线（废弃）' : '重新生效'}</button>
          )}
          {canManage(role) && (
            <button className="btn btn-sm btn-danger" type="button" disabled={remove.isPending} onClick={askDelete}>
              <Trash />删除</button>
          )}
        </div>
        {err && <p role="alert" className="kb-error">{err.message}</p>}
        {editing && (
          <form className="kb-editor" onSubmit={e => { e.preventDefault(); if (text.trim()) save.mutate(); }}>
            <textarea className="input kb-textarea" aria-label="文档正文" value={text} onChange={e => setText(e.target.value)} />
            <div className="kb-form-actions">
              <button className="btn btn-primary btn-sm" type="submit" disabled={save.isPending || !text.trim()}>
                <FloppyDisk />{save.isPending ? '保存中…' : '保存并重建片段'}</button>
              <button className="btn btn-sm" type="button" onClick={() => { setEditing(false); setText(doc.content || ''); }}>取消</button>
            </div>
          </form>
        )}
        <p className="sec-title" style={{ marginTop: 18 }}>片段（{doc.chunks?.length || 0}）</p>
        <div className="kb-chunks">
          {(doc.chunks || []).map(c => (
            <div key={c.id} ref={c.id === chunkId ? chunkRef : undefined} className={`chunk${c.id === chunkId ? ' target' : ''}`}>
              <div className="chunk-head">
                <span className="mono">{c.heading_path || '（无标题）'}</span>
                <span className="faint mono">行 {c.line_start}-{c.line_end}</span>
                <span className="faint mono ml-auto">#{c.seq}</span>
              </div>
              <pre className="chunk-body">{c.content}</pre>
            </div>
          ))}
          {chunkId && (
            <button className="btn btn-sm" type="button" onClick={onChunkClear}><X />取消高亮</button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- evaluation view ---------- */
function EvalPanel({ evalRuns, active, evalId, setEvalId, role }: {
  evalRuns: EvalRun[]; active: EvalRun | undefined; evalId: string | null;
  setEvalId: (id: string) => void; role: string | null;
}) {
  const { project } = useWorkbench();
  const qc = useQueryClient();
  const run = useMutation({
    mutationFn: () => api.runEval(project),
    onSuccess: d => {
      setEvalId(d.id);
      qc.invalidateQueries({ queryKey: ['evalRuns', project] });
      qc.invalidateQueries({ queryKey: ['evalRun', d.id] });
      toast('评估完成，结果已留档');
    },
  });
  const m = active?.metrics;
  const metric = (k: string, label: string) => (
    <div className="metric-card" key={k}><span className="metric-label">{label}</span>
      <span className="metric-value">{m?.[k] ?? '—'}</span></div>
  );
  return (
    <div className="panel">
      <div className="panel-head">
        <h2>检索评估</h2>
        <span className="faint" style={{ fontSize: 12.5 }}>固定问题集 · 按身份检索 · 留档对比</span>
        <div className="ml-auto kb-eval-actions">
          {evalRuns.length > 0 && (
            <Select label="历史评估" width={240} value={evalId || evalRuns[0].id}
              options={evalRuns.map(r => ({
                value: r.id, label: `${ago(r.created_at)} · ${r.metrics.passed}/${r.metrics.total}`,
              }))} onChange={setEvalId} />
          )}
          <button className="btn btn-primary" type="button" disabled={run.isPending || !canEdit(role)}
            onClick={() => run.mutate()}><ArrowClockwise />{run.isPending ? '评估中…' : '运行评估'}</button>
        </div>
      </div>
      <div className="panel-body">
        {run.error && <p role="alert" className="kb-error">{run.error.message}</p>}
        {!active && <Empty icon={<ArrowClockwise />} title="还没有评估记录">运行一次评估，查看命中率、缺口判定与泄漏检查</Empty>}
        {active && m && (
          <>
            <div className="metric-grid">
              {metric('passed', '通过 / 总数')}
              {metric('hit_at_k', 'hit@k')}
              {metric('recall_at_k', 'recall@k')}
              {metric('full_hit', 'full_hit')}
              {metric('gap_accuracy', 'gap_accuracy')}
              {metric('leak_count', 'leak_count')}
              {metric('denied_correct', 'denied_correct')}
            </div>
            <p className="faint kb-meta">模型 <span className="mono">{active.embedding_model}</span> · k={active.k} · 共 {m.total} 题 · 通过 {m.passed} 题</p>
            <div className="kb-eval-table">
              <div className="kb-eval-row kb-eval-head">
                <span>题目</span><span>身份</span><span>实际</span><span>命中证据</span><span>结果</span><span>原因</span>
              </div>
              {(active.results || []).map(r => (
                <div key={r.id} className="kb-eval-row">
                  <span><span className="mono faint">{r.id}</span> {r.question}</span>
                  <span className="mono">{r.as_login}</span>
                  <span>{r.denied ? '被拒绝' : r.gap ? '知识缺口' : `${r.hits.length} 条命中`}</span>
                  <span className="kb-eval-hits">
                    {r.matched_gold.map((g, i) => <span key={i} className="mono">
                      {g.redacted ? `✓ 需 ${g.min_role} 及以上角色查看` : `✓ ${g.doc} · ${g.heading}`}
                    </span>)}
                    {r.hits.slice(0, 3).map((h, i) => (
                      <span key={i} className="mono faint">
                        {h.redacted ? `需 ${h.min_role} 及以上角色查看` : `${h.doc} · ${h.heading_path}`}
                      </span>
                    ))}
                    {!r.matched_gold.length && !r.hits.length && <span className="faint">—</span>}
                  </span>
                  <span>{r.passed
                    ? <Badge tone="success" size="sm" glyph={<Check />}>通过</Badge>
                    : <Badge tone="error" size="sm" glyph={<X />}>未通过</Badge>}</span>
                  <span className="faint">{r.reasons.join('；')}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function KnowledgePage() {
  const { project, user } = useWorkbench();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<'search' | 'doc' | 'eval'>('search');
  const [docId, setDocId] = useState<string | null>(params.get('doc'));
  const [chunkId, setChunkId] = useState<string | null>(params.get('chunk'));
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [kw, setKw] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [evalId, setEvalId] = useState<string | null>(null);

  const docs = useQuery({ queryKey: ['docs', project, user], queryFn: () => api.knowledgeDocs(project) });
  const docQ = useQuery({ queryKey: ['doc', docId, user], queryFn: () => api.knowledgeDoc(docId!), enabled: !!docId });
  const projQ = useQuery({ queryKey: ['project', project, user], queryFn: () => api.project(project) });
  const evalRuns = useQuery({ queryKey: ['evalRuns', project, user], queryFn: () => api.evalRuns(project) });
  const evalQ = useQuery({ queryKey: ['evalRun', evalId, user], queryFn: () => api.evalRun(evalId!), enabled: !!evalId });

  // deep link: /knowledge?doc=<id>&chunk=<chunkId> from a spec citation
  useEffect(() => {
    const d = params.get('doc');
    if (d) { setDocId(d); setChunkId(params.get('chunk')); setTab('doc'); }
  }, [params]);

  useEffect(() => {
    if (!evalId && evalRuns.data?.length) setEvalId(evalRuns.data[0].id);
  }, [evalId, evalRuns.data]);

  const openDoc = (id: string, chunk?: string | null) => {
    setDocId(id);
    setChunkId(chunk ?? null);
    setTab('doc');
    setParams({ doc: id, ...(chunk ? { chunk } : {}) }, { replace: true });
  };
  const role = projQ.data?.my_role ?? null;
  const all = docs.data || [];
  const shown = all.filter(d =>
    (typeFilter === 'all' || d.doc_type === typeFilter)
    && (statusFilter === 'all' || d.status === statusFilter)
    && (d.title + d.slug).toLowerCase().includes(kw.toLowerCase()));

  const docSide = (
    <div className="kb-side">
      <div className="side-head">
        <h2>文档</h2>
        <button className="btn btn-sm btn-primary ml-auto" type="button" onClick={() => setShowNew(v => !v)}>
          <Plus />新增文档</button>
      </div>
      <div className="kb-filters">
        <Select label="类型筛选" value={typeFilter} options={TYPE_FILTER} onChange={setTypeFilter} />
        <Select label="状态筛选" value={statusFilter} options={STATUS_FILTER} onChange={setStatusFilter} />
      </div>
      <div className="search kb-side-search"><MagnifyingGlass />
        <input className="input" placeholder="搜索标题或 slug" aria-label="搜索文档" value={kw}
          onChange={e => setKw(e.target.value)} />
      </div>
      <div className="kb-doclist">
        {shown.map(d => (
          <button key={d.id} type="button" className={`side-item kb-doc${docId === d.id && tab === 'doc' ? ' on' : ''}`}
            onClick={() => openDoc(d.id)}>
            <span className="lbl">{d.title}</span>
            <span className="kb-doc-meta">
              <span className="mono faint">{DOC_TYPE_LABEL[d.doc_type] || d.doc_type} · v{d.version}</span>
              <DocBadge status={d.status} size="sm" />
              {d.min_role !== 'viewer' && <Badge tone="warn" size="sm">{d.min_role}+</Badge>}
            </span>
          </button>
        ))}
        {!shown.length && <p className="side-note">{docs.isLoading ? '加载中…' : '没有匹配的文档'}</p>}
      </div>
    </div>
  );

  let body;
  if (docs.isLoading) body = <Loading />;
  else if (docs.error) body = <ErrorView error={docs.error} />;
  else body = (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>知识库</h1>
          <p>{project} · 企业规范、数据字典与故障复盘；检索结果带引用编号，可定位到原文片段</p>
        </div>
        <div className="actions">
          <button className="btn btn-icon" type="button" aria-label="刷新" data-tip="刷新"
            onClick={() => { docs.refetch(); evalRuns.refetch(); }}><ArrowClockwise /></button>
        </div>
      </div>
      {showNew && (
        <NewDocForm onClose={() => setShowNew(false)}
          onCreated={d => { setShowNew(false); openDoc(d.id); }} />
      )}
      <div className="kb-tabs">
        <Tabs value={tab} onChange={k => setTab(k as 'search' | 'doc' | 'eval')}
          items={[
            { key: 'search', label: '检索' },
            { key: 'doc', label: '文档', count: all.length },
            { key: 'eval', label: '评估', count: evalRuns.data?.length },
          ]} />
      </div>
      {tab === 'search' && <SearchPanel onOpen={(id, c) => openDoc(id, c)} />}
      {tab === 'doc' && (
        <div className="with-side with-side--docs">
          <section className="panel inpage-side" aria-label="文档列表">{docSide}</section>
          <div style={{ minWidth: 0 }}>
            {!docId ? <div className="panel"><Empty icon={<UploadSimple />} title="选择一份文档">从左侧列表选择文档查看元数据与片段</Empty></div>
              : docQ.isLoading ? <Loading />
                : docQ.error ? <ErrorView error={docQ.error} />
                  : docQ.data && (
                    <DocPanel doc={docQ.data} chunkId={chunkId} role={role} onChunkClear={() => {
                      setChunkId(null); setParams({ doc: docQ.data!.id }, { replace: true });
                    }} onDeleted={() => { setDocId(null); setTab('search'); }} />
                  )}
          </div>
        </div>
      )}
      {tab === 'eval' && (
        <EvalPanel evalRuns={evalRuns.data || []} active={evalQ.data} evalId={evalId}
          setEvalId={setEvalId} role={role} />
      )}
    </div>
  );
  return <Shell crumbs={['知识库']}>{body}</Shell>;
}
