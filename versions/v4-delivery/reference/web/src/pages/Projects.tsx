import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Folders, User, UserMinus, UserPlus } from '@phosphor-icons/react';
import { ApiError, api, type Member } from '../api';
import { Shell, useWorkbench } from '../shell';
import { Badge, Empty, ErrorView, Loading, Select, useConfirm } from '../ui';

const ROLE_LABEL: Record<string, string> = { owner: 'Owner', maintainer: 'Maintainer', developer: 'Developer', viewer: 'Viewer' };
const ROLE_OPTIONS = Object.entries(ROLE_LABEL).map(([value, label]) => ({ value, label }));

export function ProjectList() {
  const { user } = useWorkbench();
  const q = useQuery({ queryKey: ['projects', user], queryFn: api.projects });
  let body;
  if (q.isLoading) body = <Loading />;
  else if (q.error) body = <ErrorView error={q.error} />;
  else body = (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>项目</h1>
          <p>北辰云商 · 你参与的 {q.data!.length} 个项目</p>
        </div>
      </div>
      {q.data!.length === 0
        ? <div className="panel">
            <Empty icon={<Folders />} title="你还没有加入任何项目">请联系项目 owner 把你加为成员</Empty>
          </div>
        : <div className="grid">{q.data!.map(p => (
          <Link key={p.key} className="panel pcard" to={`/projects/${p.key}`}>
            <div className="pcard-top">
              <span className="ico-box"><Folders /></span>
              <span className="pkey">{p.key}</span>
            </div>
            <h2>{p.name}</h2>
            <p className="desc">{p.description}</p>
            <div className="kpi">
              <div className="kpi-cell"><span className="k">负责人</span><span className="v">{p.owner?.name || '—'}</span></div>
              <div className="kpi-cell"><span className="k">成员</span><span className="v">{p.members}</span></div>
              <div className="kpi-cell"><span className="k">需求</span><span className="v">{p.requirements}</span></div>
              <div className="kpi-cell"><span className="k">运行</span><span className="v">{p.runs}</span></div>
              <div className="kpi-cell"><span className="k">文档</span><span className="v">{p.documents}</span></div>
              <div className="kpi-cell"><span className="k">规格</span><span className="v">{p.specs}</span></div>
            </div>
          </Link>))}</div>}
    </div>
  );
  return <Shell crumbs={['项目']}>{body}</Shell>;
}

/* rendered inside <Shell>, so useConfirm() reaches the ConfirmProvider in shell.tsx */
function MemberRows({ members, owner, onRemove }: {
  members: Member[]; owner: boolean; onRemove: (login: string) => void;
}) {
  const confirm = useConfirm();
  const askRemove = async (m: Member) => {
    const ok = await confirm({
      title: `移除成员 ${m.name}？`, danger: true, okText: '移除成员',
      body: `${m.name}（${m.login}）将不能再访问这个项目的需求和运行记录，已经产生的数据不会被删除。`,
    });
    if (ok) onRemove(m.login);
  };
  return (
    <div className="rows">
      {members.map(m => (
        <div key={m.login} className="row row--members" style={{ cursor: 'default' }}>
          <span className="avatar">{m.name[0]}</span>
          <span className="t1">{m.name} <span className="faint mono">{m.login}</span></span>
          <Badge tone={m.role === 'owner' ? 'accent' : 'neutral'} glyph={<User />}>{ROLE_LABEL[m.role]}</Badge>
          {owner && m.role !== 'owner'
            ? <button className="btn btn-sm btn-ghost btn-icon hover-act" type="button" aria-label={`移除 ${m.name}`}
                data-tip="移除成员" onClick={() => askRemove(m)}><UserMinus /></button>
            : <span />}
        </div>
      ))}
    </div>
  );
}

export function ProjectDetail() {
  const { key = '' } = useParams();
  const { user } = useWorkbench();
  const qc = useQueryClient();
  const project = useQuery({ queryKey: ['project', key, user], queryFn: () => api.project(key) });
  const members = useQuery({ queryKey: ['members', key, user], queryFn: () => api.members(key), enabled: project.isSuccess });
  const [login, setLogin] = useState('');
  const [role, setRole] = useState('developer');
  const [err, setErr] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['members', key] }); qc.invalidateQueries({ queryKey: ['project', key] }); };
  const add = useMutation({
    mutationFn: () => fetchJSON(`/projects/${key}/members`, 'POST', { login, role }),
    onSuccess: () => { setLogin(''); setErr(''); refresh(); },
    onError: e => setErr(e.message),
  });
  const remove = useMutation({
    mutationFn: (l: string) => fetchJSON(`/projects/${key}/members/${l}`, 'DELETE'),
    onSuccess: refresh, onError: e => setErr(e.message),
  });

  let body;
  if (project.isLoading) body = <Loading />;
  else if (project.error) body = <ErrorView error={project.error} />;
  else {
    const p = project.data!;
    const owner = p.my_role === 'owner';
    body = (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>{p.name}</h1>
            <p>{p.description}</p>
          </div>
          <div className="actions">
            <span className="chip mono">{p.key}</span>
          </div>
        </div>
        <div className="panel">
          <div className="panel-head">
            <h2>成员</h2>
            <Badge tone="neutral" size="sm">{p.members} 人</Badge>
            <span className="ml-auto" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              {!owner && <span className="faint" style={{ fontSize: 12.5, marginRight: 8 }}>
                只有 owner 可以管理成员 · 你的角色：{p.my_role}</span>}
              <Link className="btn btn-ghost btn-sm" to="/requirements">需求 <span className="mono faint">{p.requirements}</span></Link>
              <Link className="btn btn-ghost btn-sm" to="/specs">规格 <span className="mono faint">{p.specs}</span></Link>
              <Link className="btn btn-ghost btn-sm" to="/knowledge">文档 <span className="mono faint">{p.documents}</span></Link>
              <Link className="btn btn-ghost btn-sm" to="/runs">运行 <span className="mono faint">{p.runs}</span></Link>
            </span>
          </div>
          {owner && (
            <form className="panel-head" onSubmit={e => { e.preventDefault(); if (login) add.mutate(); }}>
              <input className="input" placeholder="登录名，如 guest" aria-label="成员登录名" value={login} onChange={e => setLogin(e.target.value)} />
              <Select label="角色" value={role} options={ROLE_OPTIONS} onChange={setRole} width={132} />
              <button className="btn btn-primary" type="submit" disabled={add.isPending}><UserPlus />添加成员</button>
              {err && <span role="alert" style={{ color: 'var(--error)', fontSize: 12.5 }}>{err}</span>}
            </form>
          )}
          <MemberRows members={members.data || []} owner={owner} onRemove={l => remove.mutate(l)} />
        </div>
      </div>
    );
  }
  return <Shell crumbs={['项目', key]}>{body}</Shell>;
}

/* member endpoints are only used here, so they stay local instead of widening api.ts */
async function fetchJSON(path: string, method: string, data?: unknown) {
  const res = await fetch('/api/v1' + path, {
    method, headers: { 'Content-Type': 'application/json', 'X-Dev-User': localStorage.getItem('sc.user') || 'daniel' },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (res.status === 204) return null;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error?.code || 'HTTP_ERROR', body.error?.message || res.statusText);
  return body;
}
