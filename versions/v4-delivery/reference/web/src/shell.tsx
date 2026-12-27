/* Workbench chrome: text sidebar (collapsible to icons), top bar (collapse, crumbs, dev identity), main, artifact drawer. */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowsClockwise, BookOpenText, CaretDown, CaretRight, ChatCircleDots, Check, Columns, Flask, MapTrifold,
  Moon, Pulse, Scroll, SidebarSimple, Sun,
} from '@phosphor-icons/react';
import { api, getUser, setUser } from './api';
import { TooltipHost } from './ui';

/* dev identities offered in the menu; the backend still checks membership for every request */
export const DEV_USERS = [
  { login: 'henry', name: 'Henry', note: 'PAY · owner' },
  { login: 'daniel', name: 'Daniel', note: 'PAY · developer' },
  { login: 'oliver', name: 'Oliver', note: 'PAY · maintainer' },
  { login: 'guest', name: 'Guest', note: '非成员' },
];

type Ctx = { user: string; project: string; switchUser: (l: string) => void; switchProject: (k: string) => void };
const WorkbenchCtx = createContext<Ctx>(null!);
export const useWorkbench = () => useContext(WorkbenchCtx);

export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [user, setU] = useState(getUser());
  const [project, setP] = useState(localStorage.getItem('sc.project') || 'PAY');
  const switchUser = (l: string) => { setUser(l); setU(l); qc.clear(); };
  const switchProject = (k: string) => { localStorage.setItem('sc.project', k); setP(k); };
  return <WorkbenchCtx.Provider value={{ user, project, switchUser, switchProject }}>{children}</WorkbenchCtx.Provider>;
}

const SIDE_COLLAPSED_KEY = 'sc.sideCollapsed';

function ThemeButton() {
  const [theme, setTheme] = useState(localStorage.getItem('sc.theme') || 'light');
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('sc.theme', theme); }, [theme]);
  return (
    <button className="nav-item" type="button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
      {theme === 'dark' ? <Sun /> : <Moon />}<span className="lbl">{theme === 'dark' ? '浅色主题' : '深色主题'}</span>
    </button>
  );
}

function IdentityMenu() {
  const { user, switchUser, project } = useWorkbench();
  const [open, setOpen] = useState(false);
  const me = DEV_USERS.find(u => u.login === user) || DEV_USERS[1];
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest('.idmenu')) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  return (
    <div className="idmenu">
      <button type="button" className="idbtn" aria-haspopup="menu" aria-expanded={open} aria-label={`切换开发身份，当前 ${me.name}`}
        onClick={() => setOpen(!open)}>
        <span className="avatar">{me.name[0]}</span><span className="who">{me.name}</span>
        <small className="who">{project} · {me.note.replace(/^[A-Z]+ · /, '')}</small><CaretDown className="caret" />
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-note"><Flask /> 开发身份 · 正式鉴权上线后替换</div>
          {DEV_USERS.map(u => (
            <button key={u.login} type="button" role="menuitemradio" aria-checked={u.login === user} className="menu-item"
              onClick={() => { switchUser(u.login); setOpen(false); }}>
              <span className="avatar">{u.name[0]}</span><span>{u.name}</span><span className="faint ml-auto" style={{ fontSize: 12 }}>{u.note}</span>
              {u.login === user && <Check style={{ color: 'var(--accent)' }} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Sidebar({ collapsed }: { collapsed: boolean }) {
  const { project, switchProject, user } = useWorkbench();
  const loc = useLocation();
  const nav = useNavigate();
  const projects = useQuery({ queryKey: ['projects', user], queryFn: api.projects });
  const roadmap = useQuery({ queryKey: ['roadmap'], queryFn: api.roadmap });
  const member = !!projects.data?.some(p => p.key === project);
  const board = useQuery({ queryKey: ['board', project, user], queryFn: () => api.board(project), enabled: member });
  const sm = board.data?.summary;
  const is = (p: string) => (loc.pathname.startsWith(p) ? ' active' : '');
  return (
    <aside className="nav" aria-label="主导航">
      <Link className="brand" to="/requirements" aria-label="ShipCycle 需求看板">
        <span className="brand-mark" aria-hidden="true"><ArrowsClockwise weight="bold" /></span>
        <span className="brand-name">ShipCycle<small>交付工作台</small></span>
      </Link>
      <div className="nav-group">
        {!collapsed && <p className="nav-label">工作</p>}
        <Link className={`nav-item${is('/requirements')}`} to="/requirements" data-tip="需求看板" data-tip-side="right">
          <Columns /><span className="lbl">需求看板</span>
          {!!sm?.actionable && <span className="nav-count hot" aria-label={`待你决定 ${sm.actionable} 条`}>{sm.actionable}</span>}
        </Link>
        <Link className={`nav-item${is('/assistant')}`} to="/assistant" data-tip="研发助理" data-tip-side="right">
          <ChatCircleDots /><span className="lbl">研发助理</span>
        </Link>
        <Link className={`nav-item${is('/runs')}`} to="/runs" data-tip="运行" data-tip-side="right">
          <Pulse /><span className="lbl">运行</span>
          {!!sm?.working && <span className="nav-count" aria-label={`进行中 ${sm.working} 个`}><span className="lamp" />{sm.working}</span>}
        </Link>
      </div>
      <div className="nav-group">
        {!collapsed && <p className="nav-label">资产</p>}
        <Link className={`nav-item${is('/specs')}`} to="/specs" data-tip="规格包" data-tip-side="right">
          <Scroll /><span className="lbl">规格包</span>
        </Link>
        <Link className={`nav-item${is('/knowledge')}`} to="/knowledge" data-tip="知识库" data-tip-side="right">
          <BookOpenText /><span className="lbl">知识库</span>
        </Link>
      </div>
      <div className="nav-group">
        {!collapsed && <p className="nav-label">项目</p>}
        {(projects.data || []).length
          ? projects.data!.map(p => (
            <button key={p.key} type="button" className={`nav-item${project === p.key ? ' active' : ''}`}
              data-tip={`${p.key} · ${p.name}`} data-tip-side="right" aria-pressed={project === p.key}
              onClick={() => { switchProject(p.key); if (!loc.pathname.startsWith('/requirements')) nav('/requirements'); }}>
              <span className="nav-dot" aria-hidden="true">{p.key[0]}</span>
              <span className="lbl">{p.key}</span><span className="role">{p.my_role}</span>
              {project === p.key && <Check className="ph-check" weight="bold" />}
            </button>
          ))
          : !collapsed && <p className="nav-empty">你还没有加入任何项目</p>}
      </div>
      <div className="nav-spacer" />
      <div className="nav-group nav-foot">
        <Link className={`nav-item${is('/roadmap')}`} to="/roadmap" data-tip="功能地图" data-tip-side="right">
          <MapTrifold /><span className="lbl">功能地图</span>
          {roadmap.data && <span className="role mono">{roadmap.data.current_version}</span>}
        </Link>
        <ThemeButton />
      </div>
    </aside>
  );
}

export function Shell({ crumbs, drawer, wide, children }: {
  crumbs: ReactNode[]; drawer?: ReactNode; wide?: boolean; children: ReactNode;
}) {
  const { project } = useWorkbench();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDE_COLLAPSED_KEY) === '1');
  const toggleSide = () => setCollapsed(c => {
    const next = !c;
    localStorage.setItem(SIDE_COLLAPSED_KEY, next ? '1' : '0');
    return next;
  });
  return (
    <>
      <TooltipHost />
      <div className={`app${collapsed ? ' is-collapsed' : ''}${drawer ? ' has-drawer' : ''}`}>
        <Sidebar collapsed={collapsed} />
        <div className="frame">
          <header className="topbar">
            <button className="icon-btn" id="collapseBtn" type="button" aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
              data-tip={collapsed ? '展开侧栏' : '收起侧栏'} onClick={toggleSide}><SidebarSimple /></button>
            <nav className="crumbs" aria-label="面包屑">
              <Link to="/requirements">{project}</Link><CaretRight />
              {crumbs.map((c, i) => i < crumbs.length - 1
                ? <span key={i} style={{ display: 'contents' }}><span>{c}</span><CaretRight /></span>
                : <b key={i}>{c}</b>)}
            </nav>
            <div className="top-right"><IdentityMenu /></div>
          </header>
          <main id="main" tabIndex={-1} className={wide ? 'is-wide' : undefined}>{children}</main>
        </div>
        {drawer && <aside className="drawer" aria-label="产物">{drawer}</aside>}
      </div>
    </>
  );
}
