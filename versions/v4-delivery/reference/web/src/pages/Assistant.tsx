import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowsClockwise, CaretRight, ChatCircle, Folders, PaperPlaneRight, Plus, Pulse, WarningCircle } from '@phosphor-icons/react';
import { api, streamRunEvents, type Run } from '../api';
import { Shell, useWorkbench } from '../shell';
import { ErrorView, KIND_LABEL, LIVE_STATES, RunBadge, Tokens } from '../ui';

function RunCard({ run }: { run: Run }) {
  const tok = run.prompt_tokens == null ? null : run.prompt_tokens + (run.completion_tokens || 0);
  return (
    <Link className="runcard" to={`/runs/${run.number}`}>
      <Pulse /><span className="mono">{run.number}</span><span>· {KIND_LABEL[run.kind]}</span>
      <RunBadge state={run.state} /><span className="faint">Token <Tokens v={tok} /></span><CaretRight className="faint" />
    </Link>
  );
}

function SessionSide({ current }: { current?: string }) {
  const { project, user } = useWorkbench();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['sessions', project, user], queryFn: () => api.sessions(project) });
  const create = useMutation({
    mutationFn: () => api.createSession(project),
    onSuccess: s => { qc.invalidateQueries({ queryKey: ['sessions'] }); nav(`/assistant/${s.id}`); },
  });
  return (<>
    <div className="side-head"><h2>会话</h2>
      <button className="btn btn-sm btn-soft ml-auto" type="button" disabled={create.isPending} onClick={() => create.mutate()}><Plus />新会话</button></div>
    {q.error && <p className="side-note">{q.error.message}</p>}
    {(q.data || []).map(s => (
      <Link key={s.id} className={`side-item${s.id === current ? ' on' : ''}`} to={`/assistant/${s.id}`}>
        <ChatCircle /><span className="lbl">{s.title}</span>
        {s.status === 'running' && <span className="lamp ml-auto" style={{ color: 'var(--info)' }} aria-label="回复中" />}
        {s.status === 'failed' && <WarningCircle className="ml-auto" style={{ color: 'var(--error)' }} aria-label="回复失败" />}
      </Link>))}
    {q.data && !q.data.length && <div className="side-note">还没有会话，点右上角新建一个</div>}
  </>);
}

export function AssistantPage() {
  const { sid } = useParams();
  const { project, user } = useWorkbench();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const q = useQuery({ queryKey: ['session', sid, user], queryFn: () => api.session(sid!), enabled: !!sid });
  const msgs = q.data?.messages || [];
  const pendingRun = useQuery({ queryKey: ['pending', sid], enabled: false, queryFn: () => null as Run | null });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['session'] }); qc.invalidateQueries({ queryKey: ['sessions'] }); };

  const send = useMutation({
    mutationFn: async (content: string) => {
      const id = sid || (await api.createSession(project)).id;
      const res = await api.sendMessage(id, content);
      return { id, run: res.run };
    },
    onSuccess: ({ id, run }) => {
      setText('');
      qc.setQueryData(['pending', id], LIVE_STATES.has(run.state) ? run : null);
      if (id !== sid) nav(`/assistant/${id}`);
      refresh();
    },
  });
  const live = pendingRun.data && LIVE_STATES.has(pendingRun.data.state) ? pendingRun.data : null;
  useEffect(() => {
    if (!live) return;
    return streamRunEvents(live.id, t => { if (t === 'end') qc.setQueryData(['pending', sid], null); refresh(); });
  }, [live?.id]); // eslint-disable-line

  const empty = !msgs.length;
  const body = q.error ? <ErrorView error={q.error} /> : (
    <div className="chat" style={{ padding: 0, minHeight: 0 }}>
      <div className="msgs">
        {empty && <div className="chat-hero">
          <div className="mark"><ArrowsClockwise weight="bold" /></div>
          <h1>研发助理</h1>
          <p className="muted">把一句话需求交给我，我来登记、澄清并发起运行</p>
        </div>}
        {msgs.map(m => m.role === 'user'
          ? <div key={m.id} className="msg-user">{m.content}</div>
          : <div key={m.id} className="msg-ai"><div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>{m.run && <RunCard run={m.run} />}</div>)}
        {(send.isPending || live) && <div className="msg-ai faint">
          <span className="live"><span className="lamp" />正在回复…</span>
        </div>}
        {send.error && <p role="alert" style={{ color: 'var(--error)' }}>{send.error.message}</p>}
      </div>
      <div className="composer-wrap">
        <form className="composer" onSubmit={e => { e.preventDefault(); if (text.trim() && !send.isPending) send.mutate(text.trim()); }}>
          <textarea aria-label="输入消息" placeholder="描述需求，例如：退款不能超过原订单金额，帮我登记并澄清" value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
          <div className="composer-bar">
            <span className="chip mono" data-tip="当前项目"><Folders /> {project}</span>
            <button className="btn btn-primary ml-auto" type="submit" disabled={send.isPending || !!live || !text.trim()}><PaperPlaneRight />发送</button>
          </div>
        </form>
      </div>
    </div>
  );
  return (
    <Shell crumbs={['研发助理']}>
      <div className="with-side" style={{ maxWidth: 1200, margin: '0 auto', padding: '20px 24px 0' }}>
        <section className="panel inpage-side" aria-label="会话"><SessionSide current={sid} /></section>
        <div style={{ minWidth: 0 }}>{body}</div>
      </div>
    </Shell>
  );
}
