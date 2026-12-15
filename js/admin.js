// Panel Pantau — gate password + monitor/debug/gred/review (backend Cloudflare Worker, sandaran lokal)
import { CHAT_API_BASE, GOOGLE_CLIENT_ID } from './mcp-client.js';
const $ = s => document.querySelector(s);
const KEY = 'bestariAdminPass';
let token = sessionStorage.getItem(KEY) || '';
let sessionToken = sessionStorage.getItem('bestariSessionToken') || '';
let currentUser = null;
const storedAdminBase = localStorage.getItem('adminApiBase');
const API_BASE = storedAdminBase === 'local' ? '' : (storedAdminBase || CHAT_API_BASE).replace(/\/$/, '');
const apiUrl = p => `${API_BASE}${p}`;

const h = (t, a = {}, ...k) => {
  const e = document.createElement(t);
  for (const [n, v] of Object.entries(a)) e[n] = v;
  e.append(...k.filter(Boolean)); return e;
};
const msg = t => { $('#admin-msg').textContent = t || ''; };

// Tema Gelap/Cerah/Merah (standard dashboard) + jam langsung MYT
{
  const btns = document.querySelectorAll('[data-theme-btn]');
  const applyTheme = t => {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('bestariAdminTheme', t); } catch {}
    btns.forEach(b => {
      const on = b.dataset.themeBtn === t;
      b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
    });
  };
  btns.forEach(b => b.addEventListener('click', () => applyTheme(b.dataset.themeBtn)));
  applyTheme(document.documentElement.getAttribute('data-theme') || 'light');
  const clockEl = $('#admin-clock');
  if (clockEl) {
    const tick = () => { clockEl.textContent = new Intl.DateTimeFormat('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).format(new Date()).replace(/\bPTG\b/g, 'PM').replace(/\bPG\b/g, 'AM') + ' 🇲🇾'; };
    tick(); setInterval(tick, 1000);
  }
}

async function api(path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`; else headers['X-Admin-Token'] = token;
  const r = await fetch(apiUrl(path), {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error('Sesi tamat — log masuk semula.');
  if (!r.ok) throw new Error(data.error || `Ralat ${r.status}`);
  return data;
}
function showLogin(text) {
  $('#dashboard').hidden = true; $('#login-card').hidden = false; $('#logout-link').hidden = true;
  if (text) $('#login-msg').textContent = text;
}
function showDash() {
  $('#dashboard').hidden = false; $('#login-card').hidden = true; $('#logout-link').hidden = false;
}

$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#admin-email')?.value.trim();
  try {
    if (email) {
      const r = await (await fetch(apiUrl('/api/auth/login'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: $('#admin-pass').value }),
      })).json();
      if (!r.ok) throw new Error(r.error || 'Log masuk akaun gagal.');
      sessionToken = r.token; currentUser = r.user;
      sessionStorage.setItem('bestariSessionToken', sessionToken);
      token = '';
    } else {
      token = $('#admin-pass').value;
      const r = await (await fetch(apiUrl('/api/admin/login'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: token }),
      })).json();
      if (!r.ok) throw new Error(r.error === 'password tidak betul' ? 'Password tidak betul.' : (r.error || 'Log masuk gagal.'));
      sessionStorage.setItem(KEY, token);
      sessionToken = ''; currentUser = null;
    }
    $('#login-msg').textContent = '';
    showDash(); await loadAll(); await loadUsers();
  } catch (err) { $('#login-msg').textContent = err.message; }
});
$('#logout-link').addEventListener('click', e => {
  e.preventDefault(); sessionStorage.removeItem(KEY); sessionStorage.removeItem('bestariSessionToken'); token = ''; sessionToken = ''; location.reload();
});
$('#refresh-btn').addEventListener('click', () => loadAll().catch(err => msg(err.message)));
let autoTimer = null;
$('#admin-auto')?.addEventListener('change', e => {
  clearInterval(autoTimer);
  if (e.target.checked) autoTimer = setInterval(() => loadAll().catch(() => {}), 30000);
});

async function loadAll() {
  const [st, gr] = await Promise.all([api('/api/admin/status'), api('/api/grade')]);
  const c = st.counts;
  $('#m-visitors-today').textContent = c.visits_today;
  $('#m-visitors-total').textContent = c.visits_total;
  $('#m-enquiries').textContent = c.enquiries;
  $('#m-reviews').textContent = c.reviews_pending;
  $('#m-chat').textContent = c.chat;
  $('#m-errors').textContent = c.errors;
  $('#m-content').textContent = `${c.events} / ${c.bulletins} / ${c.jobs}`;
  $('#m-db').textContent = st.db_size_kb;
  { // Panel Perhatian & Isu (gaya standard dashboard)
    const alerts = [];
    if (c.enquiries_new) alerts.push(['warn', `${c.enquiries_new} pendaftaran belum dihubungi — semak panel di bawah.`]);
    if (c.reviews_pending) alerts.push(['warn', `${c.reviews_pending} ulasan menunggu kelulusan pengurusan.`]);
    if (c.reviews_low) alerts.push(['err', `${c.reviews_low} ulasan berpenilaian rendah (≤2★) perlu perhatian.`]);
    if (c.chat_unanswered) alerts.push(['warn', `${c.chat_unanswered} soalan chat (lokal) tidak dijawab.`]);
    if (c.dev_reports_new) alerts.push(['warn', `${c.dev_reports_new} laporan baharu untuk pembangun menunggu semakan.`]);
    if (c.errors) alerts.push(['err', `${c.errors} ralat pelayar direkodkan — semak log debug di bawah.`]);
    const box = $('#admin-alerts');
    if (box) box.replaceChildren(...(alerts.length
      ? alerts.map(([k, t]) => h('div', { className: 'dash-alert dash-alert-' + k }, t))
      : [h('div', { className: 'dash-alert dash-alert-ok' }, '✓ Semua baik — tiada isu semasa yang memerlukan perhatian.')]));
    const gen = $('#admin-generated');
    if (gen) gen.textContent = 'Dijana ' + new Date().toLocaleString('ms-MY').replace(/\bPTG\b/g, 'PM').replace(/\bPG\b/g, 'AM') + ' · Panel Admin Sistem Tadika Bestari';
  }
  $('#gas-state').textContent = st.gas_configured ? 'aktif (GAS/Sheets)' : 'belum dikonfigurasi';
  const up = st.uptime_seconds;
  $('#uptime').textContent = up < 60 ? `${up} saat` : `${Math.floor(up / 60)} minit`;
  // gred
  $('#grade-letter').textContent = gr.grade;
  $('#grade-score').textContent = `${gr.score} / 100`;
  $('#grade-checks').replaceChildren(...gr.checks.map(ch =>
    h('div', { className: 'check' },
      h('span', {}, `${ch.category}: ${ch.name} `, h('small', { className: 'hint' }, `— ${ch.detail}`)),
      h('span', { className: ch.ok ? 'ok' : 'no' }, ch.ok ? 'LULUS' : 'PERLU BAIKI'))));
  // ulasan pending
  $('#rev-list').replaceChildren(...(st.pending_reviews.length ? st.pending_reviews.map(r =>
    h('article', { className: 'card', style: 'margin-bottom:.8rem' },
      h('span', { className: 'stars' }, '★'.repeat(r.rating)),
      h('h3', {}, r.name), h('p', {}, r.text),
      h('div', { className: 'row-actions' },
        h('button', { className: 'btn mini', onclick: () => reviewAct(r.id, 'approve') }, 'Luluskan'),
        h('button', { className: 'btn mini alt', onclick: () => reviewAct(r.id, 'reject') }, 'Tolak'))))
    : [h('p', { className: 'empty' }, 'Tiada ulasan menunggu.')]));;
  // pendaftaran
  $('#enq-body').replaceChildren(...st.enquiries.map(en =>
    h('tr', {},
      h('td', {}, (en.created_at || '').slice(0, 16).replace('T', ' ')),
      h('td', {}, en.parent), h('td', {}, en.phone), h('td', {}, en.branch), h('td', {}, en.status),
      h('td', {}, h('button', { className: 'btn mini', onclick: () => enqAct(en.id) }, 'Tanda dihubungi')))));
  // kandungan + padam
  const delBtn = (table, id) => h('button', { className: 'btn mini alt', onclick: () => delRow(table, id) }, 'Padam');
  const rowLine = (table, r, label) => h('div', { className: 'check' },
    h('span', {}, label), delBtn(table, r.id));
  $('#ev-list').replaceChildren(...(st.events.length ? st.events.map(r => rowLine('events', r, `${r.event_date || '—'} · ${r.title}`)) : [h('p', { className: 'empty' }, 'Tiada event.')]));
  $('#bu-list').replaceChildren(...(st.bulletins.length ? st.bulletins.map(r => rowLine('bulletins', r, `${r.pinned ? 'PENTING · ' : ''}${r.title}${r.template ? ' · [' + r.template + ']' : ''}`)) : [h('p', { className: 'empty' }, 'Tiada buletin.')]));
  $('#job-list').replaceChildren(...(st.jobs.length ? st.jobs.map(r => rowLine('jobs', r, r.title)) : [h('p', { className: 'empty' }, 'Tiada jawatan.')]));
  const drBox = $('#dev-reports-list');
  if (drBox) drBox.replaceChildren(...((st.dev_reports || []).length ? st.dev_reports.map(r =>
    h('div', { className: 'check' },
      h('span', {}, `[${r.category}] ${r.title} — ${r.body || ''}`),
      h('small', { className: 'hint' }, `${r.priority} · ${r.status} · ${(r.created_at || '').slice(0, 16)}`)))
    : [h('p', { className: 'empty' }, 'Tiada laporan dihantar lagi.')]));
  $('#prog-list').replaceChildren(...((st.programs || []).length ? st.programs.map(r => rowLine('programs', r, `${r.title} (${r.age || '—'})`)) : [h('p', { className: 'empty' }, 'Tiada program.')]));
  // debug
  $('#err-list').replaceChildren(...(st.errors.length ? st.errors.map(r =>
    h('div', { className: 'check' }, h('span', {}, r.message), h('small', { className: 'hint' }, (r.created_at || '').slice(0, 16)))) : [h('p', { className: 'empty' }, 'Tiada ralat direkodkan. 🎉')]));
  $('#chat-list').replaceChildren(...(st.chat_recent.length ? st.chat_recent.map(r =>
    h('div', { className: 'check' }, h('span', {}, `[${r.intent}] ${r.message}`), h('small', { className: 'hint' }, (r.created_at || '').slice(0, 16)))) : [h('p', { className: 'empty' }, 'Tiada log chatbot.')]));
}

async function reviewAct(id, action) { await api('/api/admin/review', { id, action }); msg(`Ulasan #${id} ${action === 'approve' ? 'diluluskan' : 'ditolak'}.`); loadAll(); }
async function enqAct(id) { await api('/api/admin/enquiry', { id, status: 'dihubungi' }); msg(`Pertanyaan #${id} ditandakan dihubungi.`); }
async function delRow(table, id) { await api('/api/admin/delete', { table, id }); msg('Rekod dipadam.'); loadAll(); }

// Pratonton langsung template buletin semasa admin menaip/memilih
{
  const bf = document.querySelector('form[data-endpoint="/api/admin/bulletin"]');
  const AUD_LABEL = { umum: 'Umum', ibu_bapa: 'Ibu bapa', guru: 'Guru' };
  const updatePreview = () => {
    if (!bf) return;
    const fd = new FormData(bf);
    const pinned = !!bf.querySelector('[name=pinned]')?.checked;
    let tpl = String(fd.get('template') || '');
    if (!tpl) tpl = pinned ? 'penting' : fd.get('audience') === 'guru' ? 'guru' : fd.get('audience') === 'ibu_bapa' ? 'ibu_bapa' : 'umum';
    const card = $('#bulletin-preview');
    card.className = 'card bulletin tpl-' + tpl + (pinned ? ' pinned' : '');
    $('#bp-pin').style.display = (pinned || tpl === 'penting') ? '' : 'none';
    $('#bp-tag').textContent = tpl === 'event' ? 'Event' : AUD_LABEL[fd.get('audience')] || 'Umum';
    $('#bp-title').textContent = String(fd.get('title') || 'Tajuk buletin anda');
    $('#bp-body').textContent = String(fd.get('body') || 'Isi hebahan anda akan dipaparkan di sini…');
  };
  bf?.addEventListener('input', updatePreview);
  bf?.addEventListener('change', updatePreview);
  updatePreview();
}

document.querySelectorAll('form[data-endpoint]').forEach(f => f.addEventListener('submit', async e => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(f).entries());
  if (f.querySelector('[name=pinned]')) body.pinned = !!f.querySelector('[name=pinned]').checked;
  try { await api(f.dataset.endpoint, body); f.reset(); f.dispatchEvent(new Event('input', { bubbles: true })); msg('Rekod berjaya disimpan.'); loadAll(); }
  catch (err) { msg('Gagal: ' + err.message); }
}));
const gasBtn = async (id, path, label) => $(id).addEventListener('click', async () => {
  try { const r = await api(path, {}); msg(`${label}: ${JSON.stringify(r)}`); loadAll(); }
  catch (err) { msg(`${label}: ${err.message}`); }
});
gasBtn('#gas-pull-qa', '/api/admin/gas-pull', 'Segerak soalan');
gasBtn('#gas-pull-data', '/api/admin/gas-pull-data', 'Segerak dashboard');

// Senarai & cipta akaun pengguna (hanya admin)
async function loadUsers() {
  const box = $('#users-list'); if (!box) return;
  try {
    const users = await api('/api/admin/users');
    box.replaceChildren(...(users.length ? users.map(u =>
      h('div', { className: 'check' },
        h('span', {}, `${u.name} — ${u.email} · ${u.role}`),
        h('span', { className: 'row-actions' },
          h('button', { className: 'btn mini', type: 'button', onclick: () => userAct('status', u) }, u.is_active ? 'Nyahaktif' : 'Aktifkan'),
          h('button', { className: 'btn mini alt', type: 'button', onclick: () => userAct('reset', u) }, 'Reset password'))))
      : [h('p', { className: 'empty' }, 'Tiada akaun pengguna lagi. Cipta yang pertama di atas.')]));
    // betulkan label status
    box.querySelectorAll('.check span:first-child').forEach((el, i) => {
      const u = users[i]; if (u) el.textContent = `${u.name} — ${u.email} · ${u.role}${u.is_active ? '' : ' (tidak aktif)'}`;
    });
  } catch { box.replaceChildren(h('p', { className: 'empty' }, 'Senarai akaun tidak dapat dimuatkan (perlu akses admin).')); }
}
async function userAct(kind, u) {
  if (kind === 'status') {
    await api('/api/admin/users/status', { id: u.id, is_active: u.is_active ? 0 : 1 });
    msg(`Akaun ${u.email} ${u.is_active ? 'dinayahaktifkan' : 'diaktifkan'}.`);
  } else {
    const r = await api('/api/admin/users/reset', { id: u.id });
    msg(`Password sementara baharu untuk ${u.email}: ${r.temp_password} — sampaikan kepada pengguna dan minta mereka menukarnya (simpaan selamat).`);
  }
  loadUsers().catch(() => {});
}
$('#user-form')?.addEventListener('submit', async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target).entries());
  try {
    await api('/api/admin/users', f);
    e.target.reset();
    $('#user-msg').textContent = 'Akaun berjaya dicipta.';
    msg('Akaun pengguna baharu telah dicipta.');
    loadUsers().catch(() => {});
  } catch (err) { $('#user-msg').textContent = err.message; }
});

// Google Sign-In (GIS) — butang standard kami sendiri; klik mencetuskan prompt Google (atau mesej konfigurasi)
{
  let tries = 0, gisReady = false;
  const initGoogle = () => {
    if (!GOOGLE_CLIENT_ID) return;
    if (!window.google?.accounts?.id) { if (++tries < 20) setTimeout(initGoogle, 300); return; }
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: async resp => {
        try {
          const r = await (await fetch(apiUrl('/api/auth/google'), {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ credential: resp.credential }),
          })).json();
          if (!r.ok) throw new Error(r.error || 'Log masuk Google gagal.');
          sessionToken = r.token; currentUser = r.user;
          sessionStorage.setItem('bestariSessionToken', sessionToken);
          token = '';
          $('#login-msg').textContent = '';
          showDash(); await loadAll(); await loadUsers();
        } catch (err) { $('#login-msg').textContent = err.message; }
      },
    });
    gisReady = true;
  };
  initGoogle();
  $('#google-btn')?.addEventListener('click', () => {
    if (!GOOGLE_CLIENT_ID) {
      $('#login-msg').textContent = 'Google Sign-In belum tersedia buat masa ini. Sila log masuk dengan emel/password di atas.';
      return;
    }
    if (!gisReady) { $('#login-msg').textContent = 'Memuatkan Google Sign-In… cuba lagi sebentar.'; return; }
    window.google.accounts.id.prompt(n => {
      if (n.isNotDisplayed() || n.isSkippedMoment()) {
        const box = $('#google-signin'); box.innerHTML = '';
        const customBtn = $('#google-btn'); if (customBtn) customBtn.style.display = 'none'; // kekal satu butang Google sahaja pada skrin
        window.google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill' });
        $('#login-msg').textContent = 'Pilih akaun Google anda pada butang rasmi di bawah.';
      }
    });
  });
}

if (token || sessionToken) { showDash(); loadAll().then(loadUsers).catch(() => { sessionStorage.removeItem(KEY); sessionStorage.removeItem('bestariSessionToken'); token = ''; sessionToken = ''; showLogin('Sesi tamat — masukkan password semula.'); }); }
else showLogin();
