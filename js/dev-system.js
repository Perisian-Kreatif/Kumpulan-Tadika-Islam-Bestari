// Sistem Dev — URL langsung sahaja (/dev-system.html), password admin sama seperti panel.
import { CHAT_API_BASE } from './mcp-client.js';
const $ = s => document.querySelector(s);
const KEY = 'bestariAdminPass';
let token = sessionStorage.getItem(KEY) || '';

const h = (t, a = {}, ...k) => {
  const e = document.createElement(t);
  for (const [n, v] of Object.entries(a)) e[n] = v;
  e.append(...k.filter(Boolean)); return e;
};
const row = (label, value, ok = true) =>
  h('div', { className: 'check' }, h('span', {}, label), h('span', { className: ok ? 'ok' : 'no' }, value));

async function api(path) {
  const r = await fetch(path, { headers: { 'X-Admin-Token': token } });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error('Sesi tamat — masukkan password semula.');
  if (!r.ok) throw new Error(data.error || `Ralat ${r.status}`);
  return data;
}
function showLogin(text) {
  $('#dashboard').hidden = true; $('#login-card').hidden = false;
  if (text) $('#login-msg').textContent = text;
}
async function loadAll() {
  const [dev, gr, st] = await Promise.all([
    api('/api/admin/devinfo'),
    api('/api/grade'),
    api('/api/admin/status').catch(() => null),
  ]);
  $('#dashboard').hidden = false; $('#login-card').hidden = true;
  $('#dev-updated').textContent = 'Terakhir disemak: ' + new Date().toLocaleString('ms-MY');
  const s = dev.system;
  $('#d-platform').textContent = s.platform;
  $('#d-python').textContent = s.python;
  $('#d-pid').textContent = s.pid;
  $('#d-uptime').textContent = s.uptime_seconds < 60 ? `${s.uptime_seconds} saat` : `${Math.floor(s.uptime_seconds / 60)} minit`;
  $('#d-grade').textContent = `${gr.grade} (${gr.score})`;
  $('#d-root').textContent = s.root;
  if (st) $('#d-visits').textContent = `${st.counts.visits_today} / ${st.counts.visits_total}`;
  $('#dev-env').replaceChildren(...Object.entries(dev.env).map(([k, present]) =>
    row(h('span', {}, k), present ? 'ADA' : 'TIADA', present)));
  $('#dev-db').replaceChildren(
    ...Object.entries(dev.database.tables).map(([t, n]) => row(t, String(n))),
    row('Saiz fail DB', `${dev.database.size_kb} KB`),
    row('Saiz server.log', `${dev.database.log_kb} KB`));
  $('#dev-git').replaceChildren(
    row('Branch', dev.git.branch || '—'),
    row('HEAD', dev.git.head || '—'),
    row('Remote origin', dev.git.remote || '—'),
    row('Fail belum commit', String(dev.git.dirty), dev.git.dirty === 0));
  $('#dev-grade').replaceChildren(...gr.checks.map(ch =>
    h('div', { className: 'check' },
      h('span', {}, `${ch.category}: ${ch.name} `, h('small', { className: 'hint' }, `— ${ch.detail}`)),
      h('span', { className: ch.ok ? 'ok' : 'no' }, ch.ok ? 'LULUS' : 'PERLU BAIKI'))));
  const errs = st?.errors || [];
  $('#dev-errors').replaceChildren(...(errs.length ? errs.map(r =>
    h('div', { className: 'check' }, h('span', {}, r.message), h('small', { className: 'hint' }, (r.created_at || '').slice(0, 16))))
    : [h('p', { className: 'empty' }, 'Tiada ralat direkodkan.')]));
  const wState = $('#dev-worker-state');
  const chatBase = CHAT_API_BASE;
  wState.textContent = chatBase ? 'DIKONFIGURASI' : 'BELUM DISEMAK';
  wState.className = chatBase ? 'ok' : 'no';
}

$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  token = $('#admin-pass').value;
  try {
    const r = await (await fetch('/api/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: token }),
    })).json();
    if (!r.ok) throw new Error(r.error === 'password tidak betul' ? 'Password tidak betul.' : (r.error || 'Log masuk gagal.'));
    sessionStorage.setItem(KEY, token);
    $('#login-msg').textContent = '';
    await loadAll();
  } catch (err) { $('#login-msg').textContent = err.message; }
});

if (token) loadAll().catch(() => { sessionStorage.removeItem(KEY); token = ''; showLogin('Sesi tamat — masukkan password semula.'); });
