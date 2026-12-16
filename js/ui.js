// UI kongsi: tema, nav, toast, jam/tarikh, reveal, status footer. Tiada logik perniagaan di sini.
import { API_BASE, timeoutSignal } from './config.js';
import { DEPLOY_TIME } from './deploy-info.js';

export const $ = s => document.querySelector(s);
export const $$ = s => [...document.querySelectorAll(s)];

export const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.filter(c => c !== null && c !== undefined && c !== false));
  return el;
};

let toastTimer;
export function showToast(msg) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}

export function fmtDateTime(value) {
  if (!value) return '—';
  return String(value).slice(0, 16).replace('T', ' ');
}

const THEMES = ['light', 'dark'];

export function initTheme() {
  const stored = localStorage.getItem('bestariTheme') || localStorage.getItem('bestariAdminTheme') || 'light';
  const apply = t => {
    const theme = THEMES.includes(t) ? t : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    try { localStorage.setItem('bestariTheme', theme); localStorage.setItem('bestariAdminTheme', theme); } catch {}
    $$('[data-theme-btn]').forEach(b => {
      const on = b.dataset.themeBtn === theme;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    const cycle = $('#theme-cycle');
    if (cycle) {
      const next = theme === 'dark' ? 'cerah' : 'gelap';
      cycle.setAttribute('aria-label', `Tukar tema ke ${next}`);
      cycle.dataset.next = theme === 'dark' ? 'light' : 'dark';
      cycle.textContent = theme === 'dark' ? '☀' : '☾';
    }
  };
  $$('[data-theme-btn]').forEach(b => b.addEventListener('click', () => apply(b.dataset.themeBtn)));
  $('#theme-cycle')?.addEventListener('click', e => apply(e.currentTarget.dataset.next || 'dark'));
  apply(stored);
}

export function initNav() {
  const page = location.pathname.split('/').pop() || 'index.html';
  $$('.nav a').forEach(a => {
    if (a.getAttribute('href') === page) {
      a.classList.add('active');
      a.setAttribute('aria-current', 'page');
    }
  });
  addEventListener('scroll', () => $('#topbar')?.classList.toggle('scrolled', scrollY > 8), { passive: true });

  const toggle = $('#nav-toggle'), nav = $('#main-nav');
  if (!toggle || !nav) return;
  const set = open => {
    nav.classList.toggle('open', open);
    toggle.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu');
  };
  toggle.addEventListener('click', () => set(!nav.classList.contains('open')));
  nav.addEventListener('click', e => { if (e.target.closest('a')) set(false); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && nav.classList.contains('open')) { set(false); toggle.focus(); }
  });
}

export function initClock() {
  const dEl = $('#today-date');
  if (dEl) {
    const now = new Date();
    const ms = new Intl.DateTimeFormat('ms-MY', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
    const short = new Intl.DateTimeFormat('ms-MY', { weekday: 'short', day: 'numeric', month: 'short' }).format(now);
    let hj = '';
    try { hj = new Intl.DateTimeFormat('ms-MY-u-ca-islamic', { day: 'numeric', month: 'long', year: 'numeric' }).format(now); } catch {}
    const longEl = document.createElement('span');
    longEl.className = 'date-long';
    longEl.textContent = `Kuala Langat — ${ms}${hj ? ' · ' + hj : ''}`;
    const shortEl = document.createElement('span');
    shortEl.className = 'date-short';
    shortEl.textContent = `Kuala Langat — ${short}`;
    dEl.replaceChildren(longEl, shortEl);
  }
  const clockEl = $('#live-clock');
  if (clockEl) {
    const tick = () => {
      clockEl.textContent = new Intl.DateTimeFormat('ms-MY', {
        timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true,
      }).format(new Date()).replace(/\bPTG\b/g, 'PM').replace(/\bPG\b/g, 'AM');
    };
    tick();
    setInterval(tick, 1000);
  }
}

export function initReveal() {
  const els = $$('.reveal');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !('IntersectionObserver' in window)) { els.forEach(el => el.classList.add('in')); return; }
  const io = new IntersectionObserver(entries => entries.forEach(en => {
    if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
  }), { threshold: 0.12 });
  els.forEach(el => io.observe(el));
}

/** Status sistem footer: semak /api/health setiap minit + masa deploy terakhir. */
export function initFootStatus() {
  const dot = $('#sys-dot');
  const text = $('#sys-text');
  const deploy = $('#deploy-time');
  if (!dot || !text) return;
  const fmt = value => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    return new Intl.DateTimeFormat('ms-MY', {
      timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true,
    }).format(d).replace(/\bPTG\b/g, 'PM').replace(/\bPG\b/g, 'AM');
  };
  // Keutamaan: cap masa deploy yang dijana push.sh (js/deploy-info.js).
  const deployed = fmt(DEPLOY_TIME);
  if (deploy && deployed) {
    deploy.textContent = `Versi Kemaskini: ${deployed}`;
  } else if (deploy && document.lastModified) {
    const t = fmt(document.lastModified);
    if (t) deploy.textContent = `Versi Kemaskini: ${t}`;
  }
  let online = null;
  const setState = value => {
    if (value === online) return;
    online = value;
    dot.textContent = value ? '🟢' : '🔴';
    dot.classList.toggle('on', value);
    text.textContent = value
      ? 'Sistem Online · Web & semua fungsi beroperasi'
      : 'Sistem Luar Talian · Cuba lagi sebentar lagi';
  };
  const check = async () => {
    try {
      const r = await fetch(`${API_BASE}/api/health`, { signal: timeoutSignal(6000) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error('health');
      setState(true);
      const t = fmt(d.started_at);
      if (!deployed && t && deploy) deploy.textContent = `Versi Kemaskini: ${t}`;
    } catch {
      setState(false);
    }
  };
  check();
  setInterval(check, 60000);
}

/** Dipanggil sekali oleh main.js pada setiap halaman awam. */
export function initShell() {
  initTheme();
  initNav();
  initClock();
  initReveal();
  initFootStatus();
}
