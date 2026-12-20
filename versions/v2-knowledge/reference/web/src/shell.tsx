/* Workbench chrome: rail, card-style side panel, top bar (crumbs, project, dev identity), main, drawer. */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowsClockwise, BookOpenText, CaretRight, ChatCircleDots, Check, Flask, Folders, ListChecks, MapTrifold, Moon,
  Pulse, Scroll, SidebarSimple, Sun,
} from '@phosphor-icons/react';
import { api, getUser, setUser } from './api';
import { Select, TooltipHost } from './ui';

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

const NAV = [
  { to: '/assistant', label: '研发助理', icon: <ChatCircleDots /> },
  { to: '/projects', label: '项目', icon: <Folders /> },
  { to: '/requirements', label: '需求', icon: <ListChecks /> },
  { to: '/specs', label: '规格', icon: <Scroll /> },
  { to: '/knowledge', label: '知识库', icon: <BookOpenText /> },
  { to: '/runs', label: '运行', icon: <Pulse /> },
  { to: '/roadmap', label: '功能地图', icon: <MapTrifold /> },
];

const SIDE_COLLAPSED_KEY = 'sc.sideCollapsed';

function ThemeButton() {
  const [theme, setTheme] = useState(localStorage.getItem('sc.theme') || 'light');
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('sc.theme', theme); }, [theme]);
  return (
    <button className="rail-btn" type="button" aria-label="切换主题" data-tip="切换主题" data-tip-side="right"
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
      {theme === 'dark' ? <Sun /> : <Moon />}
    </button>
  );
}

function IdentityMenu() {
  const { user, switchUser } = useWorkbench();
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
      <button type="button" className="btn btn-ghost" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="avatar">{me.name[0]}</span>{me.name}<span className="faint" style={{ fontSize: 12 }}>{me.note}</span>
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-note"><Flask /> 开发身份 · 正式鉴权上线后替换</div>
          {DEV_USERS.map(u => (
            <button key={u.login} type="button" role="menuitemradio" aria-checked={u.login === user} className="menu-item"
              onClick={() => { switchUser(u.login); setOpen(false); }}>
              <span className="avatar">{u.name[0]}</span><span>{u.name}</span><span className="faint">{u.note}</span>
              {u.login === user && <Check className="ml-auto" style={{ color: 'var(--accent)' }} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ProjectPicker() {
  const { project, switchProject, user } = useWorkbench();
  const { data } = useQuery({ queryKey: ['projects', user], queryFn: api.projects });
  const options = Array.from(new Set([project, ...(data || []).map(p => p.key)])).map(k => ({ value: k, label: k }));
  return <Select label="当前项目" value={project} options={options} onChange={switchProject} width={104} />;
}

export function Shell({ crumbs, side, drawer, children }: {
  crumbs: ReactNode[]; side?: ReactNode; drawer?: ReactNode; children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDE_COLLAPSED_KEY) === '1');
  const toggleSide = () => setCollapsed(c => {
    const next = !c;
    localStorage.setItem(SIDE_COLLAPSED_KEY, next ? '1' : '0');
    return next;
  });
  const sideHidden = !!side && collapsed;
  return (
    <>
      <TooltipHost />
      <div className={`app${side ? '' : ' no-side'}${sideHidden ? ' side-collapsed' : ''}`}>
        <nav className="rail" aria-label="主导航">
          <div className="rail-brand" aria-hidden="true"><ArrowsClockwise weight="bold" /></div>
          {NAV.map(n => (
            <NavLink key={n.to} to={n.to} className={({ isActive }) => `rail-btn${isActive ? ' active' : ''}`}
              aria-label={n.label} data-tip={n.label} data-tip-side="right">{n.icon}</NavLink>
          ))}
          <div className="rail-spacer" />
          <ThemeButton />
        </nav>
        {side && !sideHidden && (
          <aside className="side" aria-label="二级导航">
            <div className="side-card">
              <div className="side-tools">
                <button className="side-collapse" type="button" aria-label="折叠侧栏" data-tip="折叠侧栏"
                  onClick={toggleSide}><SidebarSimple /></button>
              </div>
              {side}
            </div>
          </aside>
        )}
        <div className="main-col">
          <header className="topbar">
            <div className="crumbs">
              {crumbs.map((c, i) => i < crumbs.length - 1
                ? <span key={i} style={{ display: 'contents' }}><span>{c}</span><CaretRight /></span>
                : <b key={i}>{c}</b>)}
            </div>
            <div className="top-right">
              {sideHidden && (
                <button className="btn btn-icon btn-ghost" type="button" aria-label="展开侧栏" data-tip="展开侧栏"
                  onClick={toggleSide}><SidebarSimple /></button>
              )}
              <ProjectPicker /><IdentityMenu />
            </div>
          </header>
          <main id="main" tabIndex={-1}>{children}</main>
        </div>
        {drawer && <aside className="drawer" aria-label="产物">{drawer}</aside>}
      </div>
    </>
  );
}
