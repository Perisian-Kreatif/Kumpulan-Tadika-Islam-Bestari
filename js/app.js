import * as db from './db.js';
import * as view from './render.js';
import { random, ping, MCP_BASE, apiGet, apiPost } from './mcp-client.js';

const $ = s => document.querySelector(s);

// --- monitor: kira pengunjung + hantar ralat pelayar ke panel debug
apiPost('/api/visit', { path: location.pathname }).catch(() => {});
addEventListener('error', e => apiPost('/api/log', { message: e.message, source: location.pathname }).catch(() => {}));
addEventListener('unhandledrejection', e => apiPost('/api/log', { message: String(e.reason), source: location.pathname }).catch(() => {}));

// --- toast (micro-feedback)
let toastTimer;
function showToast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}

// --- tarikh hari ini (Masihi + Hijri) & kaunter pengunjung
(function today() {
  const now = new Date();
  const ms = new Intl.DateTimeFormat('ms-MY', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
  let hj = ''; try { hj = new Intl.DateTimeFormat('ms-MY-u-ca-islamic', { day: 'numeric', month: 'long', year: 'numeric' }).format(now); } catch {}
  $('#today-date').textContent = `Kuala Langat — ${ms}${hj ? ' · ' + hj : ''}`;
})();
apiGet('/api/stats', null).then(s => {
  if (!s) return;
  for (const [id, v] of [['#visitor-today', s.visitors_today], ['#visitor-total', s.visitors_total], ['#visitor-total-2', s.visitors_total]])
    if ($(id)) $(id).textContent = v.toLocaleString('ms-MY');
});

// --- data cawangan & program (IndexedDB, disegerak dari JSON)
const fromApi = await apiGet('/api/content', null);
const data = fromApi?.branches?.length ? fromApi : await db.seed();
const branches = fromApi?.branches?.length ? fromApi.branches : await db.all('branches');
const programs = fromApi?.branches?.length ? fromApi.programs : await db.all('programs');
if (fromApi?.branches?.length) for (const [s, list] of [['branches', branches], ['programs', programs]])
  for (const v of list) db.put(s, v).catch(() => {}); // cermin ke IndexedDB untuk mod luar talian
view.programs($('#programs'), programs);
const sel = $('#review-branch');
for (const b of branches) { const o = document.createElement('option'); o.textContent = b.name; o.value = b.name; sel.append(o); }
$('#stat-branches').textContent = branches.length;
view.timeline($('#timeline-list'), branches);

let filter = 'semua';
const draw = () => view.branches($('#branches'), branches, filter);
draw();
document.querySelectorAll('.chip[data-f]').forEach(c => c.addEventListener('click', () => {
  filter = c.dataset.f;
  document.querySelectorAll('.chip[data-f]').forEach(x => x.setAttribute('aria-pressed', x === c));
  draw();
}));

// --- papan pengumuman: event, buletin (tapis audien), jawatan
view.events($('#events-list'), await apiGet('/api/events', []));
view.jobs($('#jobs-list'), await apiGet('/api/jobs', []));
const loadBulletins = async aud => view.bulletins($('#bulletins-list'), await apiGet('/api/bulletins' + (aud ? `?audience=${aud}` : ''), []));
await loadBulletins('');
document.querySelectorAll('.aud-chip').forEach(c => c.addEventListener('click', () => {
  document.querySelectorAll('.aud-chip').forEach(x => x.setAttribute('aria-pressed', x === c));
  loadBulletins(c.dataset.aud);
}));

// --- ulasan ibu bapa
view.reviews($('#reviews-list'), await apiGet('/api/reviews', []));
$('#review-form').addEventListener('submit', async e => {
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
fill('quote', q, data.quotes); fill('activity', a, data.activities);
$('#more-quote').onclick = () => fill('quote', q, data.quotes);
$('#more-activity').onclick = () => fill('activity', a, data.activities);
ping().then(ok => $('#mcp-status').textContent = ok ? `Disambung ke server (${MCP_BASE})` : 'Mod luar talian: guna data tempatan');

// --- borang pendaftaran -> database pelayan (fallback IndexedDB jika luar talian)
$('#enquiry').addEventListener('submit', async e => {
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

// --- micro-interactions: pilih cawangan / mohon jawatan terus ke borang
document.addEventListener('click', e => {
  const branchBtn = e.target.closest('[data-branch]'), jobBtn = e.target.closest('[data-job]');
  const scrollToForm = field => {
    $('#hubungi').scrollIntoView({ behavior: 'smooth' });
    setTimeout(() => $(field)?.focus(), 450);
  };
  if (branchBtn) { $('#enq-branch').value = branchBtn.dataset.branch; scrollToForm('#enq-branch'); showToast(`Cawangan pilihan: ${branchBtn.dataset.branch}`); }
  if (jobBtn) {
    const note = document.querySelector('#enquiry textarea[name=note]');
    note.value = `Saya ingin memohon jawatan: ${jobBtn.dataset.job}. `;
    scrollToForm('#enquiry textarea[name=note]'); showToast(`Jawatan dipilih: ${jobBtn.dataset.job}`);
  }
});

// --- reveal on scroll, header shadow, nav aktif (hormati reduced-motion)
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const revealEls = document.querySelectorAll('.reveal');
if (reduceMotion || !('IntersectionObserver' in window)) revealEls.forEach(el => el.classList.add('in'));
else {
  const rio = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); rio.unobserve(en.target); } }), { threshold: .12 });
  revealEls.forEach(el => rio.observe(el));
}

addEventListener('scroll', () => $('#topbar').classList.toggle('scrolled', scrollY > 8), { passive: true });
const navLinks = [...document.querySelectorAll('.nav a')];
if ('IntersectionObserver' in window) {
  const nio = new IntersectionObserver(es => es.forEach(en => {
    if (en.isIntersecting) navLinks.forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + en.target.id));
  }), { rootMargin: '-35% 0px -55% 0px' });
  document.querySelectorAll('main section[id]').forEach(s => nio.observe(s));
}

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

$('#year').textContent = new Date().getFullYear();
