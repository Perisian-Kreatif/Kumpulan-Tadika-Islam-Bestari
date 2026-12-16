// Panel admin — satu aliran log masuk (akaun admin / bootstrap / Google),
// tab ringkasan, kelulusan akaun, kandungan dan laporan.
import { api, clearAdminToken, clearSession, download, getAdminToken, getToken, saveAdminToken } from './api.js';
import { fetchMe, initGoogle, loginEmail, logout, promptGoogle } from './auth.js';
import { h } from './ui.js';

const $ = s => document.querySelector(s);
const msg = text => { const el = $('#admin-msg'); if (el) el.textContent = text || ''; };
let currentUser = null;
let autoTimer = null;
let lastData = null;

const adminApi = async (path, body) => {
  try {
    return await api(path, {
      method: body === undefined ? 'GET' : 'POST',
      body: body === undefined ? null : body,
      auth: true, admin: true, timeout: 20000,
    });
  } catch (err) {
    if (err.status === 401) {
      clearAdminToken(); clearSession();
      showLogin('Sesi tamat — sila log masuk semula.');
    }
    throw err;
  }
};

// ---------------------------------------------------------------- tema/jam
const themeBtns = [...document.querySelectorAll('[data-theme-btn]')];
function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  document.documentElement.style.colorScheme = t;
  try { localStorage.setItem('bestariAdminTheme', t); } catch {}
  themeBtns.forEach(b => {
    const on = b.dataset.themeBtn === t;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
}
themeBtns.forEach(b => b.addEventListener('click', () => applyTheme(b.dataset.themeBtn)));
applyTheme(document.documentElement.getAttribute('data-theme') || localStorage.getItem('bestariAdminTheme') || 'light');

const clockEl = $('#admin-clock');
if (clockEl) {
  const tick = () => {
    clockEl.textContent = new Intl.DateTimeFormat('ms-MY', {
      timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true,
    }).format(new Date()).replace(/\bPTG\b/g, 'PM').replace(/\bPG\b/g, 'AM') + ' MYT';
  };
  tick();
  setInterval(tick, 1000);
}

// ------------------------------------------------------------------- tabs
function selectTab(name) {
  document.querySelectorAll('.tab').forEach(t => {
    t.setAttribute('aria-selected', String(t.dataset.tab === name));
  });
  document.querySelectorAll('.tab-panel').forEach(p => { p.hidden = p.dataset.panel !== name; });
  if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
}
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => selectTab(t.dataset.tab)));

// ------------------------------------------------------------- login/logout
function showLogin(text) {
  $('#dashboard').hidden = true;
  $('#login-card').hidden = false;
  if (text) $('#login-msg').textContent = text;
}
function showDash() {
  $('#dashboard').hidden = false;
  $('#login-card').hidden = true;
  selectTab((location.hash || '#ringkasan').slice(1));
}

$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#admin-email').value.trim();
  const password = $('#admin-pass').value;
  const btn = e.target.querySelector('button[type=submit]');
  $('#login-msg').textContent = '';
  btn.disabled = true;
  btn.textContent = 'Menyemak…';
  try {
    if (email) {
      const data = await loginEmail(email, password);
      if (data.user?.role !== 'admin') {
        await logout();
        throw new Error('Akaun ini bukan pentadbir.');
      }
      currentUser = data.user;
      clearAdminToken();
    } else {
      await api('/api/admin/login', { method: 'POST', body: { password } });
      saveAdminToken(password);
      currentUser = null;
    }
    showDash();
    await loadAll();
    msg('Log masuk berjaya.');
  } catch (err) {
    $('#login-msg').textContent = err.message || 'Log masuk gagal.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Log masuk';
  }
});

$('#logout-link').addEventListener('click', async () => {
  await logout().catch(() => {});
  clearAdminToken();
  location.reload();
});

// -------------------------------------------------------------- Google GIS
const googleHost = $('#google-signin');
initGoogle({
  host: googleHost,
  onSuccess: async data => {
    if (data.user?.role !== 'admin') {
      await logout();
      $('#login-msg').textContent = 'Akaun Google ini bukan pentadbir.';
      return;
    }
    currentUser = data.user;
    clearAdminToken();
    showDash();
    await loadAll();
  },
  onError: text => { $('#login-msg').textContent = text; },
});
$('#google-btn')?.addEventListener('click', () => {
  promptGoogle({
    onError: text => {
      if (googleHost && !googleHost.childElementCount) {
        initGoogle({
          host: googleHost,
          onSuccess: async data => {
            if (data.user?.role !== 'admin') {
              await logout();
              $('#login-msg').textContent = 'Akaun Google ini bukan pentadbir.';
              return;
            }
            currentUser = data.user;
            showDash();
            await loadAll();
          },
          onError: t => { $('#login-msg').textContent = t; },
        });
      }
      $('#login-msg').textContent = text;
    },
  });
});

// ----------------------------------------------------------------- helpers
const num = v => (v === undefined || v === null ? 0 : v);
const roleLabel = r => ({ admin: 'Pentadbir', guru: 'Guru', ibu_bapa: 'Ibu bapa' }[r] || r || '—');
const statusLabel = s => ({ aktif: 'Aktif', menunggu: 'Menunggu', ditolak: 'Ditolak', jemputan: 'Jemputan' }[s] || s || '—');
const line = (text, right) => h('div', { className: 'check' }, h('span', {}, text), right || null);
const empty = text => h('p', { className: 'empty' }, text);

// ------------------------------------------------------------------- data
async function loadAll() {
  const [st, gr, users] = await Promise.all([
    adminApi('/api/admin/status'),
    api('/api/grade', { timeout: 15000 }).catch(() => null),
    adminApi('/api/admin/users'),
  ]);
  lastData = { status: st, grade: gr, users };
  const c = st.counts || {};
  const pending = (st.pending_users || users.filter(u => u.status === 'menunggu'));
  $('#m-users-pending').textContent = num(c.users_pending ?? pending.length);
  $('#m-visitors-today').textContent = num(c.visits_unique_today ?? c.visits_today);
  $('#m-visitors-total').textContent = num(c.visits_unique_total ?? c.visits_total);
  $('#m-enquiries').textContent = num(c.enquiries);
  $('#m-reviews').textContent = num(c.reviews_pending);
  $('#m-chat').textContent = num(c.chat);
  $('#m-errors').textContent = num(c.errors);
  $('#m-content').textContent = `${num(c.events)} / ${num(c.bulletins)} / ${num(c.jobs)}`;

  const badge = $('#count-pending');
  badge.textContent = pending.length;
  badge.hidden = !pending.length;

  renderAlerts(c, pending.length);
  renderGrade(gr);
  renderReviews(st.pending_reviews || []);
  renderEnquiries(st.enquiries || []);
  renderPending(pending);
  renderUsers(users.filter(u => u.status !== 'menunggu'));
  renderAudit(st.audit_recent || []);
  renderContent(st);
  renderReports(st);

  $('#gas-state').textContent = st.gas_configured ? 'aktif (cermin laporan)' : 'belum dikonfigurasi (pilihan)';
  const up = num(st.uptime_seconds);
  $('#uptime').textContent = up < 60 ? `${up} saat` : up < 3600 ? `${Math.floor(up / 60)} minit` : `${Math.floor(up / 3600)} jam`;
  $('#admin-generated').textContent = 'Dijana ' + new Date().toLocaleString('ms-MY') + ' · Panel Admin Bestari';
}

function renderAlerts(c, pendingCount) {
  const alerts = [];
  if (pendingCount) alerts.push(['warn', `${pendingCount} akaun menunggu kelulusan.`, 'akaun']);
  if (num(c.enquiries_new)) alerts.push(['warn', `${c.enquiries_new} pendaftaran belum dihubungi.`, 'ringkasan']);
  if (num(c.reviews_pending)) alerts.push(['warn', `${c.reviews_pending} ulasan menunggu kelulusan.`, 'ringkasan']);
  if (num(c.reviews_low)) alerts.push(['err', `${c.reviews_low} ulasan berpenilaian rendah (≤2★) perlu perhatian.`, 'ringkasan']);
  if (num(c.chat_unanswered)) alerts.push(['warn', `${c.chat_unanswered} soalan chatbot tidak dijawab.`, 'laporan']);
  if (num(c.dev_reports_new)) alerts.push(['warn', `${c.dev_reports_new} laporan baharu untuk pembangun.`, 'laporan']);
  if (num(c.errors)) alerts.push(['err', `${c.errors} ralat pelayar direkodkan.`, 'laporan']);
  const box = $('#admin-alerts');
  box.replaceChildren(...(alerts.length
    ? alerts.map(([kind, text, tab]) => {
        const el = h('div', { className: 'dash-alert dash-alert-' + kind }, text);
        if (tab) el.append(' ', h('button', {
          type: 'button', className: 'dash-btn', onclick: () => selectTab(tab),
        }, 'Buka'));
        return el;
      })
    : [h('div', { className: 'dash-alert dash-alert-ok' }, '✓ Tiada isu yang memerlukan perhatian.')]));
}

function renderGrade(gr) {
  if (!gr) {
    $('#grade-letter').textContent = '–';
    $('#grade-score').textContent = 'tidak tersedia';
    $('#grade-checks').replaceChildren();
    return;
  }
  $('#grade-letter').textContent = gr.grade;
  $('#grade-score').textContent = `${gr.score} / 100`;
  $('#grade-checks').replaceChildren(...(gr.checks || []).map(ch =>
    h('div', { className: 'check' },
      h('span', {}, `${ch.category ? ch.category + ': ' : ''}${ch.name} `,
        h('small', { className: 'hint' }, ch.detail ? `— ${ch.detail}` : '')),
      h('span', { className: ch.ok ? 'ok' : 'no' }, ch.ok ? 'LULUS' : 'PERLU BAIKI'))));
}

function renderReviews(list) {
  $('#rev-list').replaceChildren(...(list.length ? list.map(r =>
    h('article', { className: 'card', style: 'margin-bottom:.8rem' },
      h('span', { className: 'stars' }, '★'.repeat(r.rating || 0)),
      h('h3', {}, r.name), h('p', {}, r.text),
      h('div', { className: 'row-actions' },
        h('button', { className: 'btn mini', type: 'button', onclick: () => reviewAct(r.id, 'approve') }, 'Luluskan'),
        h('button', { className: 'btn mini alt', type: 'button', onclick: () => reviewAct(r.id, 'reject') }, 'Tolak'))))
    : [empty('Tiada ulasan menunggu.')]));
}

function renderEnquiries(list) {
  $('#enq-body').replaceChildren(...(list.length ? list.map(en =>
    h('tr', {},
      h('td', {}, (en.created_at || '').slice(0, 16).replace('T', ' ')),
      h('td', {}, en.parent), h('td', {}, en.phone), h('td', {}, en.branch || '—'),
      h('td', {}, en.status || 'baru'),
      h('td', {}, en.status === 'dihubungi' ? null :
        h('button', { className: 'btn mini', type: 'button', onclick: () => enqAct(en.id) }, 'Tanda dihubungi'))))
    : [h('tr', {}, h('td', { colSpan: 6 }, 'Tiada pertanyaan lagi.'))]));
}

function userRow(u, pending = false) {
  const role = h('select', { 'aria-label': `Peranan untuk ${u.email}` });
  for (const r of ['guru', 'ibu_bapa', 'admin']) role.append(h('option', { value: r }, roleLabel(r)));
  role.value = u.requested_role || u.role || 'guru';

  const actions = h('div', { className: 'row-actions' });
  if (pending) {
    actions.append(
      role,
      h('button', { className: 'btn mini', type: 'button', onclick: () => userAct('approve', u, role.value) }, 'Luluskan'),
      h('button', { className: 'btn mini alt', type: 'button', onclick: () => userAct('reject', u) }, 'Tolak'),
    );
  } else {
    actions.append(h('span', { className: `status-pill status-${u.status}` }, statusLabel(u.status)));
    if (u.status === 'aktif') {
      actions.append(h('button', {
        className: 'btn mini alt', type: 'button', onclick: () => userAct('status', u),
      }, u.is_active ? 'Nyahaktif' : 'Aktifkan'));
    }
    if (u.status === 'ditolak') {
      actions.append(h('button', {
        className: 'btn mini', type: 'button', onclick: () => userAct('approve', u, u.requested_role || 'ibu_bapa'),
      }, 'Luluskan semula'));
    }
    if (u.status === 'aktif') {
      actions.append(h('button', {
        className: 'btn mini', type: 'button', onclick: () => userAct('reset', u),
      }, 'Reset password'));
    }
  }

  return h('div', { className: 'user-row' },
    h('div', { className: 'user-main' },
      h('b', {}, u.name || u.email),
      h('small', {}, `${u.email} · ${roleLabel(u.role)}${u.source ? ' · ' + u.source : ''}`),
      u.reject_reason ? h('small', {}, 'Sebab ditolak: ' + u.reject_reason) : null),
    actions);
}

function renderPending(list) {
  $('#pending-users').replaceChildren(...(list.length
    ? list.map(u => userRow(u, true))
    : [empty('Tiada akaun menunggu — semua permohonan telah diproses.')]));
}

function renderUsers(list) {
  $('#users-list').replaceChildren(...(list.length
    ? list.map(u => userRow(u))
    : [empty('Belum ada akaun lain.')]));
}

function renderAudit(list) {
  $('#audit-list').replaceChildren(...(list.length ? list.map(a =>
    h('div', { className: 'check' },
      h('span', {}, `${a.action} — ${a.target_email || a.actor_email || ''} ${a.detail ? '· ' + a.detail : ''}`),
      h('small', { className: 'hint' }, (a.created_at || '').slice(0, 16))))
    : [empty('Tiada jejak audit lagi.')]));
}

function renderContent(st) {
  const delBtn = (table, id) => h('button', {
    className: 'btn mini alt', type: 'button', onclick: () => delRow(table, id),
  }, 'Padam');
  const rowLine = (table, r, label) => h('div', { className: 'check' },
    h('span', {}, label), delBtn(table, r.id));

  $('#ev-list').replaceChildren(...((st.events || []).length
    ? st.events.map(r => rowLine('events', r, `${r.event_date || '—'} · ${r.title}`))
    : [empty('Tiada event.')]));
  $('#bu-list').replaceChildren(...((st.bulletins || []).length
    ? st.bulletins.map(r => rowLine('bulletins', r, `${r.pinned ? 'PENTING · ' : ''}${r.title}${r.template ? ' · [' + r.template + ']' : ''}`))
    : [empty('Tiada buletin.')]));
  $('#job-list').replaceChildren(...((st.jobs || []).length
    ? st.jobs.map(r => rowLine('jobs', r, r.title))
    : [empty('Tiada jawatan.')]));
  $('#prog-list').replaceChildren(...((st.programs || []).length
    ? st.programs.map(r => rowLine('programs', r, `${r.title} (${r.age || '—'})`))
    : [empty('Tiada program.')]));
}

function renderReports(st) {
  $('#dev-reports-list').replaceChildren(...((st.dev_reports || []).length
    ? st.dev_reports.map(r => h('div', { className: 'check' },
        h('span', {}, `[${r.category}] ${r.title} — ${r.body || ''}`),
        h('small', { className: 'hint' }, `${r.priority} · ${r.status} · ${(r.created_at || '').slice(0, 16)}`)))
    : [empty('Tiada laporan dihantar lagi.')]));

  $('#err-list').replaceChildren(...((st.errors || []).length
    ? st.errors.map(r => h('div', { className: 'check' },
        h('span', {}, r.message || r.source || ''),
        h('small', { className: 'hint' }, (r.created_at || '').slice(0, 16))))
    : [empty('Tiada ralat direkodkan.')]));

  $('#chat-list').replaceChildren(...((st.chat_recent || []).length
    ? st.chat_recent.map(r => h('div', { className: 'check' },
        h('span', {}, `[${r.intent || '—'}] ${r.message || ''}`),
        h('small', { className: 'hint' }, (r.created_at || '').slice(0, 16))))
    : [empty('Tiada log chatbot.')]));
}

// ---------------------------------------------------------- eksport/cetak
const exportMsg = text => { const el = $('#export-msg'); if (el) el.textContent = text || ''; };
const printTable = (head, rows) => h('table', {},
  h('thead', {}, h('tr', {}, ...head.map(x => h('th', {}, x)))),
  h('tbody', {}, ...(rows.length
    ? rows.map(r => h('tr', {}, ...r.map(c => h('td', {}, c == null ? '' : String(c)))))
    : [h('tr', {}, h('td', { colSpan: head.length }, 'Tiada rekod.'))])));

document.querySelectorAll('[data-export]').forEach(btn => btn.addEventListener('click', async () => {
  const kind = btn.dataset.export;
  exportMsg(`Menyediakan ${kind}…`);
  btn.disabled = true;
  try {
    await download(`/api/admin/export?table=${encodeURIComponent(kind)}`, { auth: true, admin: true });
    exportMsg(`CSV ${kind} dimuat turun.`);
  } catch (err) {
    exportMsg('Gagal eksport: ' + err.message);
  } finally {
    btn.disabled = false;
  }
}));

$('#export-json')?.addEventListener('click', () => {
  if (!lastData) return exportMsg('Muat semula data sebelum backup.');
  const payload = {
    generated_at: new Date().toISOString(),
    source: location.origin,
    status: lastData.status,
    users: lastData.users,
    grade: lastData.grade,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bestari-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  exportMsg('Backup JSON dimuat turun.');
});

$('#print-laporan')?.addEventListener('click', () => {
  if (!lastData) return exportMsg('Muat semula data sebelum cetak.');
  const { status: st, users } = lastData;
  const c = st.counts || {};
  const pending = st.pending_users || users.filter(u => u.status === 'menunggu');
  const fmt = v => String(v || '').slice(0, 16).replace('T', ' ');
  $('#print-report').replaceChildren(
    h('h1', {}, 'Laporan Ringkasan Bestari'),
    h('p', { className: 'print-meta' }, `Dijana ${new Date().toLocaleString('ms-MY')} · Tadika & Taska Islam Bestari`),
    h('h2', {}, 'Ringkasan'),
    printTable(['Metrik', 'Nilai'], [
      ['Akaun menunggu', c.users_pending ?? pending.length],
      ['Akaun aktif', c.users_active ?? '—'],
      ['Pengunjung hari ini (unik)', c.visits_unique_today ?? c.visits_today ?? 0],
      ['Jumlah pengunjung (unik)', c.visits_unique_total ?? c.visits_total ?? 0],
      ['Pertanyaan pendaftaran', c.enquiries ?? 0],
      ['Ulasan menunggu', c.reviews_pending ?? 0],
      ['Soalan chatbot', c.chat ?? 0],
      ['Ralat pelayar', c.errors ?? 0],
      ['Kandungan (event / buletin / jawatan)', `${c.events ?? 0} / ${c.bulletins ?? 0} / ${c.jobs ?? 0}`],
    ]),
    h('h2', {}, 'Akaun menunggu kelulusan'),
    printTable(['Nama', 'Emel', 'Peranan', 'Tarikh'],
      pending.map(u => [u.name, u.email, u.requested_role || u.role, fmt(u.created_at)])),
    h('h2', {}, 'Pertanyaan pendaftaran terkini'),
    printTable(['Tarikh', 'Ibu bapa', 'Telefon', 'Cawangan', 'Status'],
      (st.enquiries || []).map(e => [fmt(e.created_at), e.parent, e.phone, e.branch, e.status])),
    h('h2', {}, 'Ulasan menunggu kelulusan'),
    printTable(['Nama', 'Rating', 'Ulasan'],
      (st.pending_reviews || []).map(r => [r.name, r.rating, r.text])),
    h('h2', {}, 'Jejak audit terkini'),
    printTable(['Tarikh', 'Pelaku', 'Tindakan', 'Butiran'],
      (st.audit_recent || []).map(a => [fmt(a.created_at), a.actor_email, a.action, a.detail])),
  );
  exportMsg('Dialog cetak dibuka — pilih "Simpan sebagai PDF".');
  window.print();
});

// --------------------------------------------------------------- tindakan
async function reviewAct(id, action) {
  await adminApi('/api/admin/review', { id, action });
  msg(`Ulasan #${id} ${action === 'approve' ? 'diluluskan' : 'ditolak'}.`);
  await loadAll();
}
async function enqAct(id) {
  await adminApi('/api/admin/enquiry', { id, status: 'dihubungi' });
  msg(`Pertanyaan #${id} ditandakan dihubungi.`);
  await loadAll();
}
async function delRow(table, id) {
  if (!confirm('Padam rekod ini?')) return;
  await adminApi('/api/admin/delete', { table, id });
  msg('Rekod dipadam.');
  await loadAll();
}
async function userAct(kind, u, role) {
  try {
    if (kind === 'approve') {
      await adminApi('/api/admin/users/approve', { id: u.id, role });
      msg(`Akaun ${u.email} diluluskan sebagai ${roleLabel(role)}.`);
    } else if (kind === 'reject') {
      const reason = prompt(`Sebab tolak akaun ${u.email} (pilihan):`, '');
      if (reason === null) return;
      await adminApi('/api/admin/users/reject', { id: u.id, reason });
      msg(`Akaun ${u.email} ditolak.`);
    } else if (kind === 'status') {
      await adminApi('/api/admin/users/status', { id: u.id, is_active: u.is_active ? 0 : 1 });
      msg(`Akaun ${u.email} ${u.is_active ? 'dinyahaktifkan' : 'diaktifkan'}.`);
    } else if (kind === 'reset') {
      if (!confirm(`Jana password sementara baharu untuk ${u.email}?`)) return;
      const r = await adminApi('/api/admin/users/reset', { id: u.id });
      msg(`Password sementara ${u.email}: ${r.temp_password} — sampaikan dengan selamat dan minta pengguna menukarnya.`);
    }
    await loadAll();
  } catch (err) { msg('Gagal: ' + err.message); }
}

// --------------------------------------------------------- borang akaun
$('#invite-form')?.addEventListener('submit', async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  try {
    const r = await adminApi('/api/admin/users/invite', f);
    const link = location.origin + r.invite_path;
    $('#invite-link').value = link;
    $('#invite-result').hidden = false;
    e.target.reset();
    msg(`Pautan jemputan untuk ${f.email} dijana (sah 7 hari).`);
  } catch (err) { msg('Gagal: ' + err.message); }
});
$('#copy-invite')?.addEventListener('click', async () => {
  const input = $('#invite-link');
  try {
    await navigator.clipboard.writeText(input.value);
    msg('Pautan disalin.');
  } catch {
    input.select();
    document.execCommand('copy');
    msg('Pautan disalin.');
  }
});
$('#user-form')?.addEventListener('submit', async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  try {
    await adminApi('/api/admin/users', f);
    e.target.reset();
    $('#user-msg').textContent = 'Akaun berjaya dicipta.';
    msg(`Akaun ${f.email} dicipta.`);
    await loadAll();
  } catch (err) { $('#user-msg').textContent = err.message; }
});

// ------------------------------------------------ borang kandungan/laporan
document.querySelectorAll('form[data-endpoint]').forEach(f => f.addEventListener('submit', async e => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(f).entries());
  if (f.querySelector('[name=pinned]')) body.pinned = !!f.querySelector('[name=pinned]').checked;
  try {
    await adminApi(f.dataset.endpoint, body);
    f.reset();
    f.dispatchEvent(new Event('input', { bubbles: true }));
    msg('Rekod berjaya disimpan.');
    await loadAll();
  } catch (err) { msg('Gagal: ' + err.message); }
}));

// Pratonton langsung template buletin
{
  const bf = document.querySelector('form[data-endpoint="/api/admin/bulletin"]');
  const AUD = { umum: 'Umum', ibu_bapa: 'Ibu bapa', guru: 'Guru' };
  const update = () => {
    if (!bf) return;
    const fd = new FormData(bf);
    const pinned = !!bf.querySelector('[name=pinned]')?.checked;
    let tpl = String(fd.get('template') || '');
    if (!tpl) tpl = pinned ? 'penting' : fd.get('audience') === 'guru' ? 'guru' : fd.get('audience') === 'ibu_bapa' ? 'ibu_bapa' : 'umum';
    const card = $('#bulletin-preview');
    card.className = 'card bulletin tpl-' + tpl + (pinned ? ' pinned' : '');
    $('#bp-pin').style.display = (pinned || tpl === 'penting') ? '' : 'none';
    $('#bp-tag').textContent = tpl === 'event' ? 'Event' : AUD[fd.get('audience')] || 'Umum';
    $('#bp-title').textContent = String(fd.get('title') || 'Tajuk buletin anda');
    $('#bp-body').textContent = String(fd.get('body') || 'Isi hebahan anda akan dipaparkan di sini…');
  };
  bf?.addEventListener('input', update);
  bf?.addEventListener('change', update);
  update();
}

// --------------------------------------------------------------- muat semula
$('#refresh-btn').addEventListener('click', () => loadAll().then(() => msg('Data dimuat semula.')).catch(err => msg(err.message)));
$('#admin-auto')?.addEventListener('change', e => {
  clearInterval(autoTimer);
  if (e.target.checked) autoTimer = setInterval(() => {
    if (!$('#dashboard').hidden) loadAll().catch(() => {});
  }, 30000);
});

// -------------------------------------------------------------------- boot
(async function boot() {
  if (getAdminToken()) {
    try { await loadAll(); showDash(); return; }
    catch (err) { if (err.status !== 401) showLogin(err.message); return; }
  }
  if (getToken()) {
    const user = await fetchMe().catch(() => null);
    if (user?.role === 'admin') {
      currentUser = user;
      try { await loadAll(); showDash(); return; }
      catch (err) { showLogin(err.message); return; }
    }
    if (user) await logout().catch(() => {});
    showLogin(user ? 'Akaun anda bukan pentadbir.' : '');
    return;
  }
  showLogin();
})();
