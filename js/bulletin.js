// Rotator buletin di bar atas — satu modul untuk semua halaman.
import { apiGet } from './api.js';

const el = document.querySelector('#latest-bulletin');
if (el) {
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let items = [];
  try { items = await apiGet('/api/bulletins', { timeout: 5000 }); }
  catch { items = await fetch('static-api/bulletins.json').then(r => r.ok ? r.json() : []).catch(() => []); }
  const bulletins = (Array.isArray(items) ? items : items?.bulletins || []).filter(b => b?.title);
  const prev = document.querySelector('#bulletin-prev');
  const next = document.querySelector('#bulletin-next');
  let idx = 0, timer = null, paused = false;

  const show = (i, animate = true) => {
    if (!bulletins.length) {
      el.textContent = 'Tiada buletin terkini — lihat Papan Pengumuman';
      return;
    }
    idx = (i + bulletins.length) % bulletins.length;
    el.textContent = `${bulletins[idx].pinned ? 'PENTING · ' : ''}${bulletins[idx].title}`;
    if (animate && !reduceMotion) {
      el.classList.remove('tick-in');
      void el.offsetWidth;
      el.classList.add('tick-in');
    }
    if (prev) prev.disabled = bulletins.length < 2;
    if (next) next.disabled = bulletins.length < 2;
  };
  const restart = () => {
    clearInterval(timer);
    if (bulletins.length > 1 && !reduceMotion) {
      timer = setInterval(() => { if (!paused && !document.hidden) show(idx + 1); }, 5000);
    }
  };
  show(0, false);
  restart();
  prev?.addEventListener('click', e => { e.preventDefault(); show(idx - 1); restart(); });
  next?.addEventListener('click', e => { e.preventDefault(); show(idx + 1); restart(); });
  const bar = document.querySelector('.bulletin-bar');
  bar?.addEventListener('mouseenter', () => paused = true);
  bar?.addEventListener('mouseleave', () => paused = false);
  bar?.addEventListener('focusin', () => paused = true);
  bar?.addEventListener('focusout', () => paused = false);
}
