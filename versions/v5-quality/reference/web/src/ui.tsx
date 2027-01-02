/* Shared presentational pieces.
 * Status = colour + icon + text, never colour alone. Hover changes colour only.
 */
import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowsClockwise, CaretDown, Check, Clock, HandPalm, ListChecks, LockKey, LockSimple, PencilSimple, Pulse, Question,
  SealCheck, WarningCircle, X,
} from '@phosphor-icons/react';
import { ApiError, getUser, type BoardNext } from './api';

type Tone = 'neutral' | 'info' | 'success' | 'warn' | 'error' | 'accent';
type Glyph = 'lamp' | ReactNode;

const RUN: Record<string, [Tone, Glyph, string]> = {
  ready: ['neutral', <Clock />, '就绪'],
  executing: ['info', 'lamp', '执行中'],
  verifying: ['info', 'lamp', '验证中'],
  feedback: ['warn', <ArrowsClockwise />, '反馈'],
  repairing: ['warn', <ArrowsClockwise />, '修复中'],
  awaiting_review: ['accent', <SealCheck />, '待评审'],
  handed_off: ['warn', <HandPalm />, '已转人工'],
  succeeded: ['success', <Check />, '已完成'],
  failed: ['error', <WarningCircle />, '失败'],
  cancelled: ['neutral', <X />, '已取消'],
};
const REQ: Record<string, [Tone, Glyph, string]> = {
  pending: ['warn', <Question />, '待澄清'],
  clarified: ['accent', <ListChecks />, '已澄清'],
  active: ['info', 'lamp', '进行中'],
  done: ['success', <Check />, '已完成'],
};
const STEP: Record<string, [Tone, Glyph, string]> = {
  pending: ['neutral', <Clock />, '待执行'],
  running: ['info', 'lamp', '执行中'],
  passed: ['success', <Check />, '通过'],
  failed: ['error', <WarningCircle />, '未通过'],
  gap: ['warn', <Question />, '知识缺口'],
};
const SPEC: Record<string, [Tone, Glyph, string]> = {
  draft: ['accent', <PencilSimple />, '草稿'],
  confirmed: ['success', <SealCheck />, '已确认'],
  superseded: ['neutral', <X />, '已作废'],
};
const DOC: Record<string, [Tone, Glyph, string]> = {
  active: ['success', <Check />, '生效'],
  draft: ['warn', <PencilSimple />, '草案'],
  deprecated: ['neutral', <X />, '已废弃'],
};
export const KIND_LABEL: Record<string, string> = {
  code: '代码任务', clarify: '澄清', chat: '对话', workflow: '规格工作流',
};
export const STEP_LABEL: Record<string, string> = { analyze: '分析', design: '设计', review: '评审' };
export const DOC_TYPE_LABEL: Record<string, string> = {
  api_spec: '接口规范', db_dictionary: '数据字典', coding_standard: '编码规范', incident: '故障复盘', other: '其他',
};
export const LIVE_STATES = new Set(['ready', 'executing', 'verifying', 'feedback', 'repairing']);
export const WAITING_STATES = new Set(['awaiting_review', 'handed_off']);
export const TERMINAL_STATES = new Set(['succeeded', 'failed', 'cancelled']);
export const STOPPED_STATES = new Set(['awaiting_review', 'handed_off', 'succeeded', 'failed', 'cancelled']);
/** state → the tone the companion progress track should follow */
export const RUN_TONE: Record<string, Tone> = Object.fromEntries(
  Object.entries(RUN).map(([k, v]) => [k, v[0]]),
) as Record<string, Tone>;

export function Badge({ tone, glyph, size, children }: {
  tone: Tone; glyph?: Glyph; size?: 'sm'; children: ReactNode;
}) {
  return (
    <span className="badge" data-tone={tone} data-size={size}>
      {glyph === 'lamp' ? <span className="lamp" aria-hidden="true" /> : glyph}
      {children}
    </span>
  );
}
const from = (map: Record<string, [Tone, Glyph, string]>, k: string, size?: 'sm') => {
  const [tone, glyph, label] = map[k] || ['neutral', null, k];
  return <Badge tone={tone} glyph={glyph} size={size}>{label}</Badge>;
};
export const RunBadge = ({ state, size }: { state: string; size?: 'sm' }) => from(RUN, state, size);
export const ReqBadge = ({ status, size }: { status: string; size?: 'sm' }) => from(REQ, status, size);
export const StepBadge = ({ status, size }: { status: string; size?: 'sm' }) => from(STEP, status, size);
export const SpecBadge = ({ status, size }: { status: string; size?: 'sm' }) => from(SPEC, status, size);
export const DocBadge = ({ status, size }: { status: string; size?: 'sm' }) => from(DOC, status, size);

/** Lightweight feedback message: one reusable .toast node, visible for 2.2 seconds. */
export function toast(msg: string): void {
  let el = document.getElementById('sc-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'sc-toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  window.setTimeout(() => el?.classList.remove('show'), 2200);
}

export const Tokens = ({ v }: { v: number | null | undefined }) =>
  v == null ? <span className="faint">未知</span> : <span className="mono">{v.toLocaleString()}</span>;

/** Borderless figure: 12px label, 15/600 value. Used in page headers. */
export function Metric({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="metric">
      <span className="metric-label">{label}</span>
      <span className="metric-value">{children}</span>
    </div>
  );
}

export function Progress({ tone, pct, text }: { tone: Tone; pct: number; text: string }) {
  return (
    <span className="progress" style={{ '--t': `var(--${tone})` } as React.CSSProperties}>
      <span className="progress-track"><span className="progress-fill" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} /></span>
      <span className="progress-text">{text}</span>
    </span>
  );
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}

export function duration(a: string | null, b: string | null): string {
  if (!a) return '—';
  const ms = (b ? new Date(b) : new Date()).getTime() - new Date(a).getTime();
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`;
}

/** Error view: 403 gets the lock card that demonstrates the access-control acceptance. */
export function ErrorView({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.status === 403) {
    return (
      <div className="page"><div className="panel lock"><div className="empty">
        <div className="big"><LockKey /></div>
        <h2>{error.message}</h2>
        <p>当前身份：{getUser()}。项目内的需求和运行记录只对成员可见，请联系项目 owner 加入项目。</p>
        <p className="mono faint">HTTP 403 · {error.code}</p>
      </div></div></div>
    );
  }
  const msg = error instanceof Error ? error.message : String(error);
  return <div className="page"><div className="panel"><div className="empty"><h2>加载失败</h2><p>{msg}</p></div></div></div>;
}

export const Loading = () => <div className="page"><p className="faint">加载中…</p></div>;

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="big">{icon}</div>}
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </div>
  );
}

/* ---------- Tooltip: takes over `title` and `data-tip` (one singleton) ---------- */
export function TooltipHost() {
  const [tip, setTip] = useState<{ text: string; side: 'top' | 'right' } | null>(null);
  const node = useRef<HTMLDivElement | null>(null);
  const target = useRef<HTMLElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const hiddenTitle = useRef<{ el: HTMLElement; title: string } | null>(null);

  const place = useCallback((el: HTMLElement) => {
    const n = node.current;
    if (!n) return;
    const r = el.getBoundingClientRect();
    const w = n.offsetWidth;
    const h = n.offsetHeight;
    const gap = 8;
    const side = el.dataset.tipSide === 'right' ? 'right' : 'top';
    let top: number;
    let left: number;
    if (side === 'right') {
      top = r.top + r.height / 2 - h / 2;
      left = r.right + gap + 4;
    } else {
      top = r.top - h - gap;
      if (top < 8) top = r.bottom + gap;
      left = r.left + r.width / 2 - w / 2;
    }
    top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    n.style.left = `${Math.round(left)}px`;
    n.style.top = `${Math.round(top)}px`;
  }, []);

  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    if (hiddenTitle.current) {
      hiddenTitle.current.el.setAttribute('title', hiddenTitle.current.title);
      hiddenTitle.current = null;
    }
    target.current = null;
    setTip(null);
  }, []);

  const show = useCallback((el: HTMLElement) => {
    const title = el.getAttribute('title');
    const text = el.getAttribute('data-tip') || title;
    if (!text) return;
    if (title) {
      el.removeAttribute('title');
      hiddenTitle.current = { el, title };
    }
    target.current = el;
    setTip({ text, side: el.dataset.tipSide === 'right' ? 'right' : 'top' });
  }, []);

  useEffect(() => {
    const textOf = (el: Element) => el.getAttribute('data-tip') || el.getAttribute('title');
    const find = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip],[title]') as HTMLElement | null;
      return el && textOf(el) ? el : null;
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const el = find(e);
      if (!el || el === target.current) return;
      hide();
      timer.current = window.setTimeout(() => show(el), 400);
    };
    const out = (e: PointerEvent) => {
      const el = find(e);
      if (!el || el !== target.current) return;
      // moving between children of the same trigger is not a leave
      const to = e.relatedTarget as Node | null;
      if (to && target.current?.contains(to)) return;
      hide();
    };
    const focusIn = (e: FocusEvent) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip],[title]') as HTMLElement | null;
      if (el) { hide(); show(el); }
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerout', out);
    document.addEventListener('focusin', focusIn);
    document.addEventListener('focusout', hide);
    document.addEventListener('pointerdown', hide);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerout', out);
      document.removeEventListener('focusin', focusIn);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('pointerdown', hide);
      document.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [hide, show]);

  useLayoutEffect(() => { if (tip && target.current) place(target.current); }, [tip, place]);
  if (!tip) return null;
  return createPortal(
    <div className="tooltip" role="tooltip" ref={n => { node.current = n; if (n && target.current) place(target.current); }}>{tip.text}</div>,
    document.body,
  );
}

/* ---------- Select: replaces the native dropdown ---------- */
export type Option = { value: string; label: string; hint?: string };

export function Select({ value, options, onChange, label, className, width }: {
  value: string; options: Option[]; onChange: (v: string) => void;
  label: string; className?: string; width?: number;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement | null>(null);
  const btn = useRef<HTMLButtonElement | null>(null);
  const current = options.find(o => o.value === value) || options[0];

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [open]);

  useEffect(() => {
    if (open) setActive(Math.max(0, options.findIndex(o => o.value === value)));
  }, [open, options, value]);

  const choose = (v: string) => { onChange(v); setOpen(false); btn.current?.focus(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); setOpen(true); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); btn.current?.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(options.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(options.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(options[active].value); }
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div className={`select${className ? ` ${className}` : ''}`} ref={root} onKeyDown={onKey}>
      <button ref={btn} type="button" className="select-trigger" aria-haspopup="listbox" aria-expanded={open}
        aria-label={label} style={width ? { width } : undefined} onClick={() => setOpen(o => !o)}>
        <span className="val">{current?.label}</span><CaretDown className="caret" />
      </button>
      {open && (
        <div className="select-panel" role="listbox" aria-label={label}>
          {options.map((o, i) => (
            <button key={o.value} type="button" role="option" aria-selected={o.value === value} data-active={i === active}
              className="select-opt" onMouseEnter={() => setActive(i)} onClick={() => choose(o.value)}>
              <span>{o.label}</span>{o.hint && <span className="hint">{o.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Confirm dialog: the only entry for destructive actions ---------- */
type ConfirmOpts = { title: string; body?: ReactNode; okText?: string; cancelText?: string; danger?: boolean };
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(() => Promise.resolve(false));
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const okRef = useRef<HTMLButtonElement | null>(null);
  const back = useRef<HTMLElement | null>(null);

  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>(resolve => {
    back.current = document.activeElement as HTMLElement | null;
    setState({ ...o, resolve });
  }), []);

  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
    back.current?.focus?.();
  };

  useEffect(() => {
    if (!state) return;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close(false); }
      else if (e.key === 'Enter') { e.preventDefault(); close(true); }
      else if (e.key === 'Tab') {
        const nodes = document.querySelectorAll<HTMLElement>('.dialog button');
        if (!nodes.length) return;
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {state && createPortal(
        <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) close(false); }}>
          <div className="dialog" role="dialog" aria-modal="true" aria-label={state.title}>
            <h2>{state.danger ? <WarningCircle style={{ color: 'var(--error)' }} /> : null}{state.title}</h2>
            {state.body && <p>{state.body}</p>}
            <div className="dialog-foot">
              <button className="btn" type="button" onClick={() => close(false)}>{state.cancelText || '取消'}</button>
              <button ref={okRef} className={`btn ${state.danger ? 'btn-danger-solid' : 'btn-primary'}`} type="button"
                onClick={() => close(true)}>{state.okText || '确认'}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </ConfirmCtx.Provider>
  );
}

/* ---------- Tabs: track 34 / button 28, counts keep their tone ---------- */
export function Tabs({ items, value, onChange }: {
  items: { key: string; label: string; count?: number; tone?: 'warn' | 'danger' }[];
  value: string; onChange: (k: string) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {items.map(t => (
        <button key={t.key} className={`tab${value === t.key ? ' on' : ''}`} type="button" role="tab"
          aria-selected={value === t.key} onClick={() => onChange(t.key)}>
          {t.label}
          {t.count != null && <span className={`n${t.tone && t.count ? ` is-${t.tone}` : ''}`}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}


/* ---------- board: next step badge, signal bar, delivery path, dialogs ---------- */
const NEXT_TONE: Record<string, Tone> = { neutral: 'neutral', info: 'info', success: 'success', warn: 'warn', error: 'error', accent: 'accent' };
export const nextTone = (t: string): Tone => NEXT_TONE[t] || 'neutral';

function NextGlyph({ tone }: { tone: Tone }) {
  if (tone === 'accent') return <PencilSimple />;
  if (tone === 'warn') return <Question />;
  if (tone === 'error') return <WarningCircle />;
  if (tone === 'success') return <Check />;
  return <Clock />;
}

export function NextBadge({ next, size }: { next: BoardNext; size?: 'sm' }) {
  const tone = nextTone(next.tone);
  return <Badge tone={tone} size={size} glyph={tone === 'info' ? 'lamp' : <NextGlyph tone={tone} />}>{next.label}</Badge>;
}

export type SignalItem = {
  key: string; label: string; count: number; tone: Tone; lamp?: boolean; active?: boolean; pressed?: boolean; onClick?: () => void;
};

export function SignalBar({ title, items, link }: { title: ReactNode; items: SignalItem[]; link?: ReactNode }) {
  return (
    <div className="signal" aria-label="当前工作概览">
      <strong><Pulse />{title}</strong>
      <div className="signal-list">
        {items.map(it => (
          <button key={it.key} className={`sig${it.active ? ' on' : ''}`} type="button" data-tone={it.tone}
            aria-pressed={it.pressed ?? it.active} onClick={it.onClick}>
            {it.lamp ? <span className="lamp" /> : <span className="dot" />}{it.label} <b>{it.count}</b>
          </button>
        ))}
      </div>
      {link}
    </div>
  );
}

const PATH_LABELS = ['登记需求', 'AI 澄清', '采纳澄清', '规格工作流', '确认规格包', '代码运行', '人工评审', '合并与部署'];

export function DeliveryPath({ phase, next, layout }: { phase: number; next: BoardNext; layout: 'vertical' | 'horizontal' }) {
  const tone = next.tone === 'info' ? 'accent' : next.tone;
  const nodes = PATH_LABELS.map((label, i) => {
    let state: 'done' | 'current' | 'todo' | 'locked' = 'todo';
    let detail = '';
    if (i < phase) state = 'done';
    else if (i === phase) {
      state = 'current';
      detail = next.hint + (next.min_role !== 'viewer' && !next.actionable ? ` · 需要 ${next.min_role} 及以上` : '');
    } else if (i === 6) { state = 'locked'; detail = '后续版本开放'; }
    else if (i === 7) { state = 'locked'; detail = '后续版本开放'; }
    return { label, state, detail };
  });
  const node = (state: string) => state === 'done' ? <Check weight="bold" />
    : state === 'current' ? <span className="lamp" /> : state === 'locked' ? <LockSimple /> : null;
  if (layout === 'horizontal') {
    return (
      <ol className="stepper" style={{ '--tone': `var(--${tone})` } as CSSProperties} aria-label="交付路径">
        {nodes.map(n => (
          <li key={n.label} className="dstep" data-state={n.state}>
            <span className="node">{node(n.state)}</span><b>{n.label}</b>{n.detail && <small>{n.detail}</small>}
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ol className="path" style={{ '--tone': `var(--${tone})` } as CSSProperties} aria-label="交付路径">
      {nodes.map(n => (
        <li key={n.label} data-state={n.state}><span className="node">{node(n.state)}</span>
          <div><b>{n.label}</b>{n.detail && <small>{n.detail}</small>}</div></li>
      ))}
    </ol>
  );
}

/* 原生 <dialog> 封装：焦点由浏览器管理，Esc 关闭，关闭后焦点回到打开前的元素 */
function useDialog(open: boolean, onClose: () => void, titleId: string) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const back = useRef<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { back.current = document.activeElement as HTMLElement | null; d.showModal(); }
    else if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onNative = () => { back.current?.focus?.(); closeRef.current(); };
    d.addEventListener('close', onNative);
    return () => d.removeEventListener('close', onNative);
  }, []);
  return { ref, titleId };
}

export function SideSheet({ open, onClose, labelledBy, children }: {
  open: boolean; onClose: () => void; labelledBy: string; children: ReactNode;
}) {
  const { ref } = useDialog(open, onClose, labelledBy);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={labelledBy}
      onMouseDown={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      {open && children}
    </dialog>
  );
}

export function Modal({ open, onClose, labelledBy, children }: {
  open: boolean; onClose: () => void; labelledBy: string; children: ReactNode;
}) {
  const { ref } = useDialog(open, onClose, labelledBy);
  return (
    <dialog ref={ref} className="modal" aria-labelledby={labelledBy}
      onMouseDown={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      {open && children}
    </dialog>
  );
}
