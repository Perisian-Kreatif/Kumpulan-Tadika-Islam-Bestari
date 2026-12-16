// Halaman utama: ringkasan hari ini, kata semangat, aktiviti dan statistik.
import { apiGet } from './api.js';
import * as view from './render.js';
import { showToast } from './ui.js';

const $ = s => document.querySelector(s);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Kandungan asas: API dahulu, JSON repo sebagai sandaran (hos statik).
let data;
try {
  data = await apiGet('/api/content', { timeout: 5000 });
} catch {
  data = await fetch('data/branches.json').then(r => r.ok ? r.json() : null).catch(() => null);
}
data = data || { branches: [], programs: [], quotes: [], activities: [] };

if ($('#stat-branches')) $('#stat-branches').textContent = data.branches.length;

// Ringkasan dashboard: satu event + dua buletin terkini.
if ($('#dash-event')) {
  const events = await apiGet('/api/events', { timeout: 5000 }).catch(() => []);
  view.events($('#dash-event'), events.slice(0, 1));
}
if ($('#dash-bulletins')) {
  const bulletins = await apiGet('/api/bulletins', { timeout: 5000 }).catch(() => []);
  view.bulletins($('#dash-bulletins'), bulletins.slice(0, 2));
}

// Kata semangat & aktiviti — API (chat/content) dahulu, senarai tempatan sebagai sandaran.
const pick = list => list[Math.floor(Math.random() * Math.max(1, list.length))] || '';
async function fill(kind, out, fallback) {
  if (!out) return;
  try {
    const r = await apiGet(`/api/random?type=${kind}`, { timeout: 3500 });
    out.textContent = r.text || pick(fallback);
  } catch { out.textContent = pick(fallback); }
}
const quote = $('#quote'), activity = $('#activity');
if (quote && activity) {
  fill('quote', quote, data.quotes);
  fill('activity', activity, data.activities);
  $('#more-quote')?.addEventListener('click', () => fill('quote', quote, data.quotes));
  $('#more-activity')?.addEventListener('click', () => fill('activity', activity, data.activities));
}

// Kaunter statistik: naik sekali apabila kelihatan.
document.querySelectorAll('[data-count]').forEach(el => {
  const target = +el.dataset.count || +el.textContent || 0;
  if (reduceMotion) { el.textContent = target; return; }
  let done = false;
  new IntersectionObserver((entries, obs) => entries.forEach(en => {
    if (!en.isIntersecting || done) return;
    done = true; obs.disconnect();
    const t0 = performance.now();
    const tick = t => {
      const p = Math.min(1, (t - t0) / 800);
      el.textContent = Math.round(target * p);
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { threshold: 0.4 }).observe(el);
});

// Beri maklum balas kecil bila pengguna klik pautan luar biasa (hubungi/daftar).
document.addEventListener('click', e => {
  const cta = e.target.closest('[data-toast]');
  if (cta) showToast(cta.dataset.toast);
});
