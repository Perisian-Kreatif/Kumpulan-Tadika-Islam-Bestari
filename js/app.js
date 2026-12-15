import * as db from './db.js';
import * as view from './render.js';
import { random, ping, MCP_BASE, CHAT_API_BASE, timeoutSignal, apiGet, apiPost, loadEvents, trackVisit, getStats } from './mcp-client.js';

const $ = s => document.querySelector(s);

// --- monitor: kira pengunjung + hantar ralat pelayar ke panel debug
trackVisit(location.pathname).catch(() => {});
addEventListener('error', e => apiPost('/api/log', { message: e.message, source: location.pathname }).catch(() => {}));
addEventListener('unhandledrejection', e => apiPost('/api/log', { message: String(e.reason), source: location.pathname }).catch(() => {}));

// --- toast (micro-feedback)
let toastTimer;
function showToast(msg) {
  const t = $('#toast'); if (!t) return; t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}

// --- reveal on scroll DAFTAR AWAL (sebelum fetch data) supaya hero tak lambat muncul
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const revealEls = document.querySelectorAll('.reveal');
if (reduceMotion || !('IntersectionObserver' in window)) revealEls.forEach(el => el.classList.add('in'));
else {
  const rio = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); rio.unobserve(en.target); } }), { threshold: .12 });
  revealEls.forEach(el => rio.observe(el));
}

// --- tarikh hari ini (Masihi + Hijri) & kaunter pengunjung
(function today() {
  const now = new Date();
  const ms = new Intl.DateTimeFormat('ms-MY', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
  let hj = ''; try { hj = new Intl.DateTimeFormat('ms-MY-u-ca-islamic', { day: 'numeric', month: 'long', year: 'numeric' }).format(now); } catch {}
  const dEl = $('#today-date'); if (dEl) dEl.textContent = `Kuala Langat — ${ms}${hj ? ' · ' + hj : ''}`;
})();
const clockEl = $('#live-clock');
if (clockEl) {
  const tickClock = () => { clockEl.textContent = new Intl.DateTimeFormat('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).format(new Date()).replace(/\bPTG\b/g, 'PM').replace(/\bPG\b/g, 'AM') + ' 🇲🇾'; };
  tickClock(); setInterval(tickClock, 1000);
}
getStats().then(s => {
  if (!s) return;
  for (const [id, v] of [['#visitor-today', s.visitors_today], ['#visitor-total', s.visitors_total], ['#visitor-total-2', s.visitors_total]])
    if ($(id)) $(id).textContent = v.toLocaleString('ms-MY');
});

// --- data cawangan & program (IndexedDB, disegerak dari JSON)
const fromApi = await apiGet('/api/content', null);
let data, branches, programs;
if (fromApi?.branches?.length) {
  data = fromApi; branches = fromApi.branches; programs = fromApi.programs;
} else {
  // Utamakan JSON terus (pantas & kalis IndexedDB Safari) — IndexedDB hanya cermin latar belakang
  data = await fetch('data/branches.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .catch(() => ({ branches: [], programs: [], quotes: [], activities: [] }));
  branches = data.branches || []; programs = data.programs || [];
}
for (const [s, list] of [['branches', branches], ['programs', programs]])
  for (const v of list) db.put(s, v).catch(() => {}); // cermin ke IndexedDB untuk mod luar talian (jangan tunggu)
if ($('#programs')) view.programs($('#programs'), programs);
const sel = $('#review-branch');
if (sel) for (const b of branches) { const o = document.createElement('option'); o.textContent = b.name; o.value = b.name; sel.append(o); }
if ($('#stat-branches')) $('#stat-branches').textContent = branches.length;
if ($('#timeline-list')) view.timeline($('#timeline-list'), branches);

let filter = 'semua';
const draw = () => view.branches($('#branches'), branches, filter);
draw();
document.querySelectorAll('.chip[data-f]').forEach(c => c.addEventListener('click', () => {
  filter = c.dataset.f;
  document.querySelectorAll('.chip[data-f]').forEach(x => x.setAttribute('aria-pressed', x === c));
  draw();
}));

// --- papan pengumuman: event, buletin (tapis audien), jawatan
if ($('#events-list')) view.events($('#events-list'), await loadEvents());
if ($('#jobs-list')) view.jobs($('#jobs-list'), await apiGet('/api/jobs', []));
const loadBulletins = async aud => { const el = $('#bulletins-list'); if (el) view.bulletins(el, await apiGet('/api/bulletins' + (aud ? `?audience=${aud}` : ''), [])); };
await loadBulletins('');
const lbEl = $('#latest-bulletin');
if (lbEl) {
  let items = await apiGet('/api/bulletins', []);
  if (!items.length) items = await fetch('static-api/bulletins.json').then(r => r.ok ? r.json() : []).catch(() => []);
  const list = (Array.isArray(items) ? items : items?.bulletins || []).filter(b => b?.title);
  const prevBtn = $('#bulletin-prev'), nextBtn = $('#bulletin-next');
  let idx = 0, timer = null, paused = false;
  const show = (i, animate = true) => {
    if (!list.length) { lbEl.textContent = 'Tiada buletin terkini — lihat Papan Pengumuman'; return; }
    idx = (i + list.length) % list.length;
    lbEl.textContent = `${list[idx].pinned ? 'PENTING · ' : ''}${list[idx].title}`;
    if (animate && !reduceMotion) { lbEl.classList.remove('tick-in'); void lbEl.offsetWidth; lbEl.classList.add('tick-in'); }
    if (prevBtn) prevBtn.disabled = list.length < 2;
    if (nextBtn) nextBtn.disabled = list.length < 2;
  };
  const restart = () => {
    clearInterval(timer);
    if (list.length > 1 && !reduceMotion) timer = setInterval(() => { if (!paused && !document.hidden) show(idx + 1); }, 5000);
  };
  show(0, false); restart();
  prevBtn?.addEventListener('click', e => { e.preventDefault(); show(idx - 1); restart(); });
  nextBtn?.addEventListener('click', e => { e.preventDefault(); show(idx + 1); restart(); });
  const bar = $('.bulletin-bar');
  bar?.addEventListener('mouseenter', () => paused = true);
  bar?.addEventListener('mouseleave', () => paused = false);
  bar?.addEventListener('focusin', () => paused = true);
  bar?.addEventListener('focusout', () => paused = false);
}
// Dashboard laman utama: hanya event & buletin terkini (1 + 2)
if ($('#dash-event')) view.events($('#dash-event'), (await loadEvents()).slice(0, 1));
if ($('#dash-bulletins')) view.bulletins($('#dash-bulletins'), (await apiGet('/api/bulletins', [])).slice(0, 2));
document.querySelectorAll('.aud-chip').forEach(c => c.addEventListener('click', () => {
  document.querySelectorAll('.aud-chip').forEach(x => x.setAttribute('aria-pressed', x === c));
  loadBulletins(c.dataset.aud);
}));

// --- ulasan ibu bapa
if ($('#reviews-list')) view.reviews($('#reviews-list'), await apiGet('/api/reviews', []));
const reviewFormEl = $('#review-form');
if (reviewFormEl) reviewFormEl.addEventListener('submit', async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  try {
    const r = await apiPost('/api/review', f);
    $('#rev-msg').textContent = r.message; e.target.reset();
    showToast('Terima kasih! Ulasan anda menunggu kelulusan.');
  } catch { $('#rev-msg').textContent = 'Maaf, ulasan tidak dapat dihantar sekarang. Cuba lagi sebentar lagi.'; }
});

// --- kata semangat & aktiviti harian
const fill = async (kind, out, list) => out.textContent = await random(kind, list);
const q = $('#quote'), a = $('#activity');
if (q && a) {
  fill('quote', q, data.quotes); fill('activity', a, data.activities);
  $('#more-quote').onclick = () => fill('quote', q, data.quotes);
  $('#more-activity').onclick = () => fill('activity', a, data.activities);
  ping().then(ok => { const st = $('#mcp-status'); if (st) st.textContent = ok ? `Disambung ke server (${MCP_BASE})` : 'Mod luar talian: guna data tempatan'; });
}

// --- borang pendaftaran -> database pelayan (fallback IndexedDB jika luar talian)
const enquiryForm = $('#enquiry');
if (enquiryForm) enquiryForm.addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, btn = $('#enq-btn'), f = Object.fromEntries(new FormData(form));
  btn.disabled = true; const label = btn.textContent; btn.textContent = 'Menghantar…';
  try {
    const r = await apiPost('/api/enquiry', f);
    form.reset();
    $('#enq-msg').textContent = `${r.message} (No. rujukan: #${r.id})`;
    showToast('Pertanyaan anda telah diterima. Terima kasih!');
  } catch {
    await db.put('enquiries', { ...f, date: new Date().toISOString() }).catch(() => {});
    form.reset();
    $('#enq-msg').textContent = 'Server tidak dapat dihubungi; pertanyaan disimpan pada peranti ini sahaja. Sila hantar semula bila talian pulih.';
  } finally { btn.disabled = false; btn.textContent = label; }
});

// --- prefill dari halaman Cawangan/Kerjaya (hubungi.html)
if (enquiryForm) {
  const preBranch = sessionStorage.getItem('bestariBranch');
  if (preBranch) { $('#enq-branch').value = preBranch; sessionStorage.removeItem('bestariBranch'); showToast(`Cawangan pilihan: ${preBranch}`); }
  const preNote = sessionStorage.getItem('bestariNote');
  if (preNote) { document.querySelector('#enquiry textarea[name=note]').value = preNote; sessionStorage.removeItem('bestariNote'); }
}

// --- micro-interactions: pilih cawangan / mohon jawatan -> ke halaman Hubungi
document.addEventListener('click', e => {
  const branchBtn = e.target.closest('[data-branch]'), jobBtn = e.target.closest('[data-job]');
  if (branchBtn) { sessionStorage.setItem('bestariBranch', branchBtn.dataset.branch); location.href = 'hubungi.html'; }
  if (jobBtn) { sessionStorage.setItem('bestariNote', `Saya ingin memohon jawatan: ${jobBtn.dataset.job}. `); location.href = 'hubungi.html'; }
});

// --- header shadow (reveal telah didaftarkan awal di atas)
addEventListener('scroll', () => $('#topbar')?.classList.toggle('scrolled', scrollY > 8), { passive: true });
// Hamburger mobil: expand/hide menu
const navToggle = $('#nav-toggle'), mainNav = $('#main-nav');
if (navToggle && mainNav) {
  const setNav = open => {
    mainNav.classList.toggle('open', open);
    navToggle.classList.toggle('open', open);
    navToggle.setAttribute('aria-expanded', String(open));
    navToggle.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu');
  };
  navToggle.addEventListener('click', () => setNav(!mainNav.classList.contains('open')));
  mainNav.addEventListener('click', e => { if (e.target.closest('a')) setNav(false); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && mainNav.classList.contains('open')) { setNav(false); navToggle.focus(); }
  });
}

// Nav aktif ikut halaman semasa (tiada lagi pautan #)
// Label nav bertukar kepada "Akaun saya" apabila sesi pengguna aktif
{
  const navLogin = $('.nav-login');
  const sessTok = sessionStorage.getItem('bestariSessionToken');
  if (navLogin && sessTok) {
    navLogin.textContent = 'Akaun saya';
    fetch(`${CHAT_API_BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${sessTok}` }, signal: timeoutSignal(5000) })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.user?.name) navLogin.textContent = 'Akaun · ' + d.user.name.split(' ')[0]; })
      .catch(() => {});
  }
}
const currentPage = location.pathname.split('/').pop() || 'index.html';
document.querySelectorAll('.nav a').forEach(a => {
  if (a.getAttribute('href') === currentPage) { a.classList.add('active'); a.setAttribute('aria-current', 'page'); }
});

// --- kaunter statistik (count-up sekali apabila kelihatan)
document.querySelectorAll('[data-count]').forEach(el => {
  const target = +el.dataset.count || +el.textContent || 0;
  if (reduceMotion) { el.textContent = target; return; }
  let done = false;
  new IntersectionObserver((es, o) => es.forEach(en => {
    if (!en.isIntersecting || done) return; done = true; o.disconnect();
    const t0 = performance.now();
    const tick = t => { const p = Math.min(1, (t - t0) / 800); el.textContent = Math.round(target * p); if (p < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), { threshold: .4 }).observe(el);
});

const yearEl = $('#year'); if (yearEl) yearEl.textContent = new Date().getFullYear();
