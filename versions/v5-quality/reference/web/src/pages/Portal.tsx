import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import './portal.css';

const reduceMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Adds `in` to the element once it scrolls into view (or immediately when motion is reduced). */
function useReveal<T extends HTMLElement>(threshold = 0.25, onReveal?: (el: T) => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reveal = () => { el.classList.add('in'); onReveal?.(el); };
    if (reduceMotion() || !('IntersectionObserver' in window)) { reveal(); return; }
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { reveal(); io.disconnect(); }
    }, { threshold });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}

const STATS = [
  { to: 3, label: '验证关卡' },
  { to: 4, label: '内置工具' },
  { to: 10, label: '运行状态' },
  { to: 2, label: '执行路线' },
];

function countUp(el: HTMLElement, to: number, delay: number) {
  el.textContent = '0';
  window.setTimeout(() => {
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min((now - t0) / 700, 1);
      el.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, delay);
}

const Svg = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
const LayersIcon = () => <Svg><path d="M12 2L2 7l10 5 10-5-10-5z" /><path d="M2 17l10 5 10-5" /><path d="M2 12l10 5 10-5" /></Svg>;

const FEATURES: { title: string; desc: string; bg: string; icon: ReactNode }[] = [
  { title: '统一运行记录', desc: '聊天回复、需求澄清、代码任务走同一 Runner 接口，模型调用和事件都挂 run_id 与 trace_id',
    bg: 'linear-gradient(135deg,#1a5276,#0369a1)', icon: <LayersIcon /> },
  { title: '交付循环状态机', desc: '执行 → 验证 → 反馈 → 修复，三关验证（结构·ruff·pytest），修复次数有上限，超限转人工评审',
    bg: 'linear-gradient(135deg,#0369a1,#06b6d4)', icon: <Svg><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></Svg> },
  { title: '规格包管理', desc: '需求经 AI 澄清生成用户故事、验收标准和任务清单，人工确认后锁定版本，供代码任务直接消费',
    bg: 'linear-gradient(135deg,#0e7c74,#06b6d4)',
    icon: <Svg><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></Svg> },
  { title: '权限贯穿全流程', desc: '成员校验 require_member 覆盖所有资源，非成员返回 403，运行列表按成员关系过滤',
    bg: 'linear-gradient(135deg,#065f46,#0e7c74)', icon: <Svg><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></Svg> },
  { title: '可观测执行过程', desc: '每轮工具调用时长、Token 用量、验证详情、diff 均实时写入，支持 SSE 事件流推送',
    bg: 'linear-gradient(135deg,#4f46e5,#0369a1)', icon: <Svg><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></Svg> },
  { title: '可替换执行器', desc: 'DeepSeek API 内置 Harness 为主线；CLI 路线支持 Codex CLI 与 DeepSeek Harness（dsh）双适配',
    bg: 'linear-gradient(135deg,#b45309,#06b6d4)', icon: <Svg><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" /></Svg> },
];

const STEPS = [
  { n: '01', title: '需求澄清与规格确认', desc: '研发助理接收一句话需求，AI 生成用户故事、验收标准和任务清单，研发人员逐条确认后锁定版本',
    bg: 'linear-gradient(135deg,#1a5276,#06b6d4)' },
  { n: '02', title: 'AI 驱动的代码执行', desc: 'Harness 工具循环（读文件、写文件、执行命令）生成变更，三关验证自动运行；有失败则带反馈重试',
    bg: 'linear-gradient(135deg,#0e7c74,#06b6d4)' },
  { n: '03', title: '人工评审与合并', desc: '验证全部通过后进入待评审队列，由研发人员查看 diff 和证据后决策，全程有据可查',
    bg: 'linear-gradient(135deg,#4f46e5,#0369a1)' },
];

const CTA_TITLE = '开始 AI 驱动的研发之旅';

export function PortalPage() {
  const statsRef = useReveal<HTMLDivElement>(0.35, el => {
    if (reduceMotion()) return;
    el.querySelectorAll<HTMLElement>('[data-to]').forEach((n, i) => countUp(n, Number(n.dataset.to), i * 80));
  });
  const featRef = useReveal<HTMLDivElement>(0.2, el => {
    window.setTimeout(() => el.classList.add('settled'), 900);
  });
  const howRef = useReveal<HTMLDivElement>(0.35);
  const ctaRef = useReveal<HTMLDivElement>(0.2);

  useEffect(() => {
    const prev = document.title;
    document.title = 'ShipCycle · 企业级 AI 研发效能平台';
    return () => { document.title = prev; };
  }, []);

  const scrollToFeatures = () =>
    document.getElementById('pt-features')?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });

  return (
    <div className="portal">
      <nav className="pt-nav">
        <Link className="pt-logo" to="/">
          <span className="pt-logo-icon"><LayersIcon /></span>
          <span className="pt-brand">ShipCycle</span>
        </Link>
        <div className="pt-nav-right">
          <Link className="pt-login" to="/requirements">登录</Link>
          <Link className="pt-start" to="/projects">开始使用</Link>
        </div>
      </nav>

      <header className="pt-hero">
        <div className="pt-glow1" />
        <div className="pt-glow2" />
        <div className="pt-badge">
          <Svg><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 3v4M17 5h4M5 17v4M3 19h4" /></Svg>
          企业级 AI 研发效能平台
        </div>
        <h1>
          <span className="pt-line l1">从需求到交付，</span><br />
          <span className="pt-line l2">全链路 <span className="pt-rainbow">可追溯、可验证</span></span>
        </h1>
        <p className="pt-sub">把需求、规格、AI 运行、模型调用、工具执行和验证结果放进同一套记录，每一处改动都能追溯到需求、输入和证据。</p>
        <div className="pt-actions">
          <Link className="pt-btn-primary" to="/projects">
            <Svg><rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></Svg>
            进入工作台
          </Link>
          <button type="button" className="pt-btn-secondary" onClick={scrollToFeatures}>
            了解能力
            <Svg><polyline points="6 9 12 15 18 9" /></Svg>
          </button>
        </div>
        <div className="pt-stats" ref={statsRef}>
          {STATS.map(s => (
            <div className="pt-stat" key={s.label}>
              <div className="pt-stat-num" data-to={s.to}>{s.to}</div>
              <div className="pt-stat-label">{s.label}</div>
            </div>
          ))}
        </div>
      </header>

      <section className="pt-section" id="pt-features">
        <h2 className="pt-title">核心能力</h2>
        <div className="pt-features" ref={featRef}>
          {FEATURES.map(f => (
            <div className="pt-feat" key={f.title}>
              <div className="pt-feat-icon" style={{ background: f.bg }}>{f.icon}</div>
              <h3>{f.title}</h3>
              <p>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="pt-section">
        <h2 className="pt-title">工作流程</h2>
        <div className="pt-how" ref={howRef}>
          <div className="pt-how-line" />
          {STEPS.map(s => (
            <div className="pt-step" key={s.n}>
              <div className="pt-step-badge" style={{ background: s.bg }}><span>{s.n}</span></div>
              <div className="pt-step-body"><h3>{s.title}</h3><p>{s.desc}</p></div>
            </div>
          ))}
        </div>
      </section>

      <div className="pt-cta-wrap">
        <div className="pt-cta" ref={ctaRef}>
          <div className="pt-cta-dots" />
          <div className="pt-cta-glow" />
          <div className="pt-cta-text">
            <h2><span className="pt-cta-title">{CTA_TITLE}<span className="pt-cta-light" aria-hidden="true">{CTA_TITLE}</span></span></h2>
            <p>从需求登记到代码交付全链路管理，每一步 AI 行为都有据可查、有人把关。</p>
          </div>
          <Link className="pt-btn-white" to="/projects">
            进入工作台
            <Svg><polyline points="9 18 15 12 9 6" /></Svg>
          </Link>
        </div>
      </div>

      <div className="pt-footer-wrap">
        <footer className="pt-footer">
          <div className="pt-footer-logo"><span className="pt-footer-dot" />ShipCycle</div>
          <p>企业级 AI 研发效能平台</p>
        </footer>
      </div>
    </div>
  );
}
