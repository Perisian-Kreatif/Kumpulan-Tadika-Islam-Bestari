// Halaman daftar — pendaftaran sendiri atau penerimaan jemputan admin.
import { apiPost, saveSession } from './api.js';
import { showToast } from './ui.js';

const form = document.querySelector('#daftar-form');
const msg = document.querySelector('#daftar-msg');
const btn = document.querySelector('#daftar-btn');
const invite = new URLSearchParams(location.search).get('invite') || '';
const isInvite = !!invite;

if (isInvite) {
  document.querySelector('#daftar-title').textContent = 'Aktifkan akaun jemputan';
  document.querySelector('#daftar-intro').textContent = 'Tetapkan password anda. Akaun akan terus aktif selepas disimpan.';
  document.querySelector('#invite-info').hidden = false;
  document.querySelector('#email-field').hidden = true;
  document.querySelector('#role-field').hidden = true;
  form.querySelector('[name=email]').required = false;
}

form?.addEventListener('submit', async e => {
  e.preventDefault();
  msg.textContent = '';
  const f = Object.fromEntries(new FormData(form));
  if (f.password !== f.confirm) {
    msg.textContent = 'Password dan pengesahan tidak sepadan.';
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Menghantar…';
  try {
    if (isInvite) {
      const data = await apiPost('/api/auth/accept-invite', {
        token: invite, name: f.name, password: f.password,
      }, { timeout: 15000 });
      saveSession(data);
      showToast('Akaun anda telah diaktifkan.');
      location.replace('akaun.html');
      return;
    }
    const data = await apiPost('/api/auth/register', {
      name: f.name, email: f.email, password: f.password, role: f.role,
    }, { timeout: 15000 });
    form.hidden = true;
    document.querySelector('#daftar-done').hidden = false;
    msg.textContent = data.message || 'Pendaftaran diterima. Menunggu kelulusan admin.';
    showToast('Permohonan dihantar — menunggu kelulusan.');
  } catch (err) {
    msg.textContent = err.message || 'Pendaftaran gagal. Cuba lagi.';
  } finally {
    btn.disabled = false;
    btn.textContent = isInvite ? 'Aktifkan akaun' : 'Hantar pendaftaran';
  }
});
