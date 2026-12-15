// Halaman log masuk akaun pengguna — emel/password atau Google Sign-In,
// sesi token yang sama digunakan panel admin (sessionStorage).
import { CHAT_API_BASE, GOOGLE_CLIENT_ID, timeoutSignal } from './mcp-client.js';

const $ = s => document.querySelector(s);
const msg = t => { $('#login-msg').textContent = t || ''; };

function showAccount(user) {
  $('#login-card').hidden = true;
  const panel = $('#account-panel'); panel.hidden = false;
  $('#acc-name').textContent = user.name || user.email;
  const roleLabel = { admin: 'Pentadbir', guru: 'Guru', ibu_bapa: 'Ibu bapa' }[user.role] || user.role;
  $('#acc-meta').textContent = `${user.email} · ${roleLabel}`;
  $('#acc-admin-link').hidden = user.role !== 'admin';
  const av = $('#acc-avatar');
  if (av) { av.hidden = !user.avatar; if (user.avatar) av.src = user.avatar; }
  const nameInput = $('#prof-name'); if (nameInput) nameInput.value = user.name || '';
  const phoneInput = $('#prof-phone'); if (phoneInput) phoneInput.value = user.phone || '';
  const rmBtn = $('#prof-remove-avatar'); if (rmBtn) rmBtn.hidden = !user.avatar;
  const navLogin = $('.nav-login');
  if (navLogin) navLogin.textContent = 'Akaun · ' + (user.name || 'saya').split(' ')[0];
}
const authHeaders = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${sessionStorage.getItem('bestariSessionToken') || ''}` });
let pendingAvatar = null; // null = kekal sedia ada; '' = buang; dataURL = baharu
$('#prof-file')?.addEventListener('change', e => {
  const f = e.target.files?.[0]; if (!f) return;
  if (!f.type.startsWith('image/') || f.size > 8_000_000) { $('#profile-msg').textContent = 'Gambar tidak sah atau melebihi 8 MB.'; e.target.value = ''; return; }
  const url = URL.createObjectURL(f);
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, 256 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale)); canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    pendingAvatar = canvas.toDataURL('image/jpeg', 0.82);
    const av = $('#acc-avatar'); av.hidden = false; av.src = pendingAvatar;
    $('#prof-remove-avatar').hidden = false;
  };
  img.src = url;
});
$('#prof-remove-avatar')?.addEventListener('click', () => {
  pendingAvatar = '';
  const av = $('#acc-avatar'); av.hidden = true; av.removeAttribute('src');
  $('#prof-remove-avatar').hidden = true;
  $('#prof-file').value = '';
});
$('#profile-form')?.addEventListener('submit', async e => {
  e.preventDefault();
  const body = { name: $('#prof-name').value.trim(), phone: $('#prof-phone').value.trim() };
  if (pendingAvatar !== null) body.avatar = pendingAvatar;
  try {
    const r = await (await fetch(`${CHAT_API_BASE}/api/auth/profile`, {
      method: 'POST', headers: authHeaders(), body: JSON.stringify(body), signal: timeoutSignal(10000),
    })).json();
    if (!r.ok) throw new Error(r.error || 'Gagal menyimpan profil.');
    pendingAvatar = null;
    showAccount(r.user);
    $('#profile-msg').textContent = 'Profil berjaya dikemas kini.';
  } catch (err) { $('#profile-msg').textContent = err.message; }
});
$('#password-form')?.addEventListener('submit', async e => {
  e.preventDefault();
  if ($('#pw-new').value !== $('#pw-confirm').value) { $('#profile-msg').textContent = 'Password baharu dan pengesahan tidak sepadan.'; return; }
  try {
    const r = await (await fetch(`${CHAT_API_BASE}/api/auth/change-password`, {
      method: 'POST', headers: authHeaders(),
      body: JSON.stringify({ current_password: $('#pw-current').value, new_password: $('#pw-new').value }),
      signal: timeoutSignal(10000),
    })).json();
    if (!r.ok) throw new Error(r.error || 'Gagal menukar password.');
    e.target.reset();
    $('#profile-msg').textContent = 'Password berjaya dikemas kini. Sesi peranti lain telah ditamatkan.';
  } catch (err) { $('#profile-msg').textContent = err.message; }
});
async function fetchMe() {
  const tok = sessionStorage.getItem('bestariSessionToken');
  if (!tok) return null;
  try {
    const r = await fetch(`${CHAT_API_BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${tok}` }, signal: timeoutSignal(6000) });
    const d = await r.json().catch(() => ({}));
    return r.ok ? d.user : null;
  } catch { return null; }
}
async function acceptSession(data) {
  sessionStorage.setItem('bestariSessionToken', data.token);
  sessionStorage.setItem('bestariUser', JSON.stringify(data.user));
  showAccount(data.user);
}
$('#acc-logout')?.addEventListener('click', async () => {
  const tok = sessionStorage.getItem('bestariSessionToken');
  try { await fetch(`${CHAT_API_BASE}/api/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${tok || ''}` }, signal: timeoutSignal(5000) }); } catch {}
  sessionStorage.removeItem('bestariSessionToken');
  sessionStorage.removeItem('bestariUser');
  location.reload();
});
$('#account-login-form')?.addEventListener('submit', async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target).entries());
  try {
    const r = await (await fetch(`${CHAT_API_BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(f), signal: timeoutSignal(10000),
    })).json();
    if (!r.ok) throw new Error(r.error || 'Log masuk gagal.');
    msg(''); await acceptSession(r);
  } catch (err) { msg(err.message === 'Failed to fetch' ? 'Tidak dapat dihubungi pelayan. Cuba lagi sebentar lagi.' : err.message); }
});

// Google Sign-In — butang standard kami; klik membuka prompt Google
{
  let tries = 0, gisReady = false;
  const initGoogle = () => {
    if (!GOOGLE_CLIENT_ID) return;
    if (!window.google?.accounts?.id) { if (++tries < 20) setTimeout(initGoogle, 300); return; }
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: async resp => {
        try {
          const r = await (await fetch(`${CHAT_API_BASE}/api/auth/google`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ credential: resp.credential }),
          })).json();
          if (!r.ok) throw new Error(r.error || 'Log masuk Google gagal.');
          msg(''); await acceptSession(r);
        } catch (err) { msg(err.message); }
      },
    });
    gisReady = true;
  };
  initGoogle();
  $('#google-btn')?.addEventListener('click', () => {
    if (!GOOGLE_CLIENT_ID) {
      msg('Google Sign-In belum tersedia buat masa ini. Sila log masuk dengan emel/password di atas.');
      return;
    }
    if (!gisReady) { msg('Memuatkan Google Sign-In… cuba lagi sebentar.'); return; }
    window.google.accounts.id.prompt(n => {
      if (n.isNotDisplayed() || n.isSkippedMoment()) {
        const box = $('#google-signin'); box.innerHTML = '';
        const customBtn = $('#google-btn'); if (customBtn) customBtn.style.display = 'none'; // kekal satu butang Google sahaja pada skrin
        window.google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill' });
        msg('Pilih akaun Google anda pada butang rasmi di bawah.');
      }
    });
  });
}

fetchMe().then(u => { if (u) showAccount(u); });
