// Halaman log masuk — satu aliran untuk emel/password dan Google.
import { fetchMe, initGoogle, loginEmail, promptGoogle, toastError } from './auth.js';
import { showToast } from './ui.js';

const form = document.querySelector('#login-form');
const msg = document.querySelector('#login-msg');
const btn = form?.querySelector('button[type=submit]');
const params = new URLSearchParams(location.search);
const next = params.get('next') || 'akaun.html';

const go = user => {
  const dest = user?.role === 'admin' && !params.get('next') ? 'admin.html' : next;
  location.replace(dest);
};

// Sudah log masuk? Terus ke akaun.
const existing = await fetchMe().catch(() => null);
if (existing) go(existing);

form?.addEventListener('submit', async e => {
  e.preventDefault();
  msg.textContent = '';
  const f = Object.fromEntries(new FormData(form));
  btn.disabled = true;
  btn.textContent = 'Menyemak…';
  try {
    const data = await loginEmail(f.email, f.password);
    showToast('Selamat kembali, ' + (data.user?.name || ''));
    go(data.user);
  } catch (err) {
    msg.textContent = toastError(err, 'Log masuk gagal. Cuba lagi.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Log masuk';
  }
});

const googleHost = document.querySelector('#google-signin');
initGoogle({
  host: googleHost,
  onSuccess: data => { showToast('Log masuk Google berjaya.'); go(data.user); },
  onError: text => { msg.textContent = text; },
});

document.querySelector('#google-btn')?.addEventListener('click', () => {
  promptGoogle({
    onError: text => {
      // Butang rasmi Google dipaparkan sebagai sandaran jika prompt tidak muncul.
      if (googleHost && !googleHost.childElementCount) {
        initGoogle({
          host: googleHost,
          onSuccess: data => go(data.user),
          onError: t => { msg.textContent = t; },
        });
      }
      msg.textContent = text;
    },
  });
});
