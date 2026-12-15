// Dashboard Operasi (/dev-system.html) — URL langsung sahaja, password admin sama seperti panel.
import { CHAT_API_BASE, timeoutSignal } from './mcp-client.js';

const $ = s => document.querySelector(s);
const KEY = 'bestariAdminPass';
let token = sessionStorage.getItem(KEY) || '';
let sessionToken = sessionStorage.getItem('bestariSessionToken') || '';
const storedAdminBase = localStorage.getItem('adminApiBase');
const API_BASE = storedAdminBase === 'local' ? '' : (storedAdminBase || CHAT_API_BASE).replace(/\/$/, '');
const apiUrl = p => `${API_BASE}${p}`;

const h = (t, a = {}, ...k) => {
  const e = document.createElement(t);
  for (const [n, v] of Object.entries(a)) e[n] = v;
  e.append(...k.filter(Boolean)); return e;
};
const row = (label, value, ok = true) =>
  h('div', { className: 'check' }, h('span', {}, label), h('span', { className: ok ? 'ok' : 'no' }, value));
const listOrEmpty = (el, items, make, emptyText) =>
  el.replaceChildren(...(items.length ? items.map(make) : [h('p', { className: 'empty' }, emptyText)]));

async function api(path) {
  const headers = sessionToken ? { Authorization: `Bearer ${sessionToken}` } : { 'X-Admin-Token': token };
  const r = await fetch(apiUrl(path), { headers });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error('Sesi tamat — masukkan password semula.');
  if (!r.ok) throw new Error(data.error || `Ralat ${r.status}`);
  return data;
}
async function workerStats() {
  if (!CHAT_API_BASE) return null;
  try {
    const r = await fetch(`${CHAT_API_BASE}/api/stats`, { signal: timeoutSignal(5000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
function showLogin(text) {
  $('#dashboard').hidden = true; $('#login-card').hidden = false;
  if (text) $('#login-msg').textContent = text;
}

async function loadAll() {
  const [st, gr, wx] = await Promise.all([api('/api/admin/status'), api('/api/grade'), workerStats()]);
  const c = st.counts;
  $('#dashboard').hidden = false; $('#login-card').hidden = true;
  $('#dev-updated').textContent = 'Terakhir disemak: ' + new Date().toLocaleString('ms-MY').replace(/\bPTG\b/g, 'PM').replace(/\bPG\b/g, 'AM');

  // Pelawat sebenar (Worker/D1) — sandaran kiraan lokal jika Worker tidak dapat dihubungi
  $('#d-unique-today').textContent = wx ? wx.visitors_today : c.visits_today;
  $('#d-unique-total').textContent = wx ? wx.visitors_total : c.visits_total;
  $('#d-pageviews-today').textContent = wx ? wx.pageviews_today : c.visits_today;
  $('#d-pageviews-total').textContent = wx ? wx.pageviews_total : c.visits_total;
  $('#d-countries').textContent = wx?.top_countries?.length
    ? 'Negara pelawat teratas: ' + wx.top_countries.map(x => `${x.country} (${x.count})`).join(' · ') : '';
  $('#d-enq-new').textContent = c.enquiries_new ?? 0;
  $('#d-rev-pending').textContent = c.reviews_pending;
  $('#d-chat-unanswered').textContent = c.chat_unanswered ?? 0;
  $('#d-errors').textContent = c.errors;

  // Isu & aduan
  listOrEmpty($('#d-enq-new-list'), st.enquiries.filter(e => e.status === 'baru'), e =>
    h('div', { className: 'check' },
      h('span', {}, `${e.parent} — ${e.phone} (${e.branch || 'tiada cawangan dipilih'})`),
      h('small', { className: 'hint' }, (e.created_at || '').slice(0, 16))),
    'Tiada pendaftaran yang menunggu untuk dihubungi. ✅');
  const revIssues = [
    ...st.pending_reviews.map(r => ({ tag: 'MENUNGGU', text: `${r.name}: ${r.text}` })),
    ...(st.reviews_low || []).map(r => ({ tag: `★${r.rating}`, text: `${r.name}: ${r.text}` })),
  ];
  listOrEmpty($('#d-review-issues'), revIssues, r =>
    h('div', { className: 'check' }, h('span', {}, `(${r.tag}) ${r.text}`), h('span', { className: 'no' }, 'PERLU SEMAK')),
    'Tiada ulasan menunggu atau berbintang rendah. ✅');
  listOrEmpty($('#d-chat-list'), st.chat_unanswered || [], r =>
    h('div', { className: 'check' }, h('span', {}, r.message), h('small', { className: 'hint' }, (r.created_at || '').slice(0, 16))),
    'Tiada soalan tak dijawab direkodkan (chat lokal). ✅');
  listOrEmpty($('#d-errors-list'), st.errors, r =>
    h('div', { className: 'check' }, h('span', {}, r.message), h('small', { className: 'hint' }, (r.created_at || '').slice(0, 16))),
    'Tiada ralat sistem direkodkan. ✅');

  // Keseluruhan database
  const tableLabels = {
    enquiries: `${c.enquiries} pendaftaran (${c.enquiries_new ?? 0} belum dihubungi)`,
    visits_total: `${c.visits_total} muatan lokal`, visits_today: `${c.visits_today} hari ini (lokal)`,
    reviews_pending: `${c.reviews_pending} ulasan menunggu`, reviews_approved: `${c.reviews_approved} ulasan diluluskan`,
    reviews_low: `${c.reviews_low ?? 0} ulasan ≤2★`, chat: `${c.chat} log chat lokal`,
    chat_unanswered: `${c.chat_unanswered ?? 0} soalan tak dijawab`, errors: `${c.errors} ralat`,
    events: `${c.events} event`, bulletins: `${c.bulletins} buletin`, jobs: `${c.jobs} jawatan`,
    programs: `${c.programs} program`, qa_dynamic: `${c.qa_dynamic} soalan dynamic`,
  };
  $('#d-db-tables').replaceChildren(...Object.entries(tableLabels).map(([k, v]) => row(k, v)));
  listOrEmpty($('#d-db-enq'), st.enquiries, e =>
    h('div', { className: 'check' }, h('span', {}, `${e.parent} — ${e.branch || '—'}`), h('small', { className: 'hint' }, e.status)), 'Tiada pendaftaran lagi.');
  listOrEmpty($('#d-db-events'), st.events, e =>
    h('div', { className: 'check' }, h('span', {}, e.title), h('small', { className: 'hint' }, e.event_date || '')), 'Tiada event direkodkan.');
  listOrEmpty($('#d-db-bulletins'), st.bulletins, b =>
    h('div', { className: 'check' }, h('span', {}, `${b.pinned ? 'PENTING · ' : ''}${b.title}`), h('small', { className: 'hint' }, b.audience)), 'Tiada buletin direkodkan.');
  listOrEmpty($('#d-db-jobs'), st.jobs, j =>
    h('div', { className: 'check' }, h('span', {}, j.title), h('small', { className: 'hint' }, j.closing_date || 'terbuka')), 'Tiada jawatan direkodkan.');

  // Gred
  listOrEmpty($('#dev-reports-list'), st.dev_reports || [], r =>
    h('div', { className: 'check' },
      h('span', {}, `[${r.category}] ${r.title} — ${r.body || ''}`),
      h('small', { className: 'hint' }, `${r.priority} · ${r.status} · ${r.reporter || ''} · ${(r.created_at || '').slice(0, 16)}`)),
    'Tiada laporan daripada pengurus lagi.');
  $('#dev-grade').replaceChildren(
    h('div', { className: 'check' }, h('span', {}, 'Skor keseluruhan'), h('span', { className: 'ok' }, `${gr.grade} (${gr.score}/100)`)),
    ...gr.checks.map(ch =>
      h('div', { className: 'check' },
        h('span', {}, `${ch.category}: ${ch.name} `, h('small', { className: 'hint' }, `— ${ch.detail}`)),
        h('span', { className: ch.ok ? 'ok' : 'no' }, ch.ok ? 'LULUS' : 'PERLU BAIKI'))));
}

$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  token = $('#admin-pass').value;
  try {
    const r = await (await fetch(apiUrl('/api/admin/login'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: token }),
    })).json();
    if (!r.ok) throw new Error(r.error === 'password tidak betul' ? 'Password tidak betul.' : (r.error || 'Log masuk gagal.'));
    sessionStorage.setItem(KEY, token);
    $('#login-msg').textContent = '';
    await loadAll();
  } catch (err) { $('#login-msg').textContent = err.message; }
});

if (token || sessionToken) loadAll().catch(() => { sessionStorage.removeItem(KEY); sessionStorage.removeItem('bestariSessionToken'); token = ''; sessionToken = ''; showLogin('Sesi tamat — masukkan password semula.'); });
