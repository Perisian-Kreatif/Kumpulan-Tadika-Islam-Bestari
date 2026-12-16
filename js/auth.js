// Keadaan sesi dikongsi semua halaman: log masuk, Google, /me, log keluar, nav.
import { API_BASE, GOOGLE_CLIENT_ID, timeoutSignal } from './config.js';
import { apiGet, apiPost, clearSession, getStoredUser, getToken, saveSession } from './api.js';
import { showToast } from './ui.js';

export { getToken, getStoredUser };

export async function loginEmail(email, password) {
  const data = await apiPost('/api/auth/login', { email, password });
  saveSession(data);
  refreshNav(data.user);
  return data;
}

export async function logout() {
  try { await apiPost('/api/auth/logout', {}, { auth: true, timeout: 5000 }); } catch {}
  clearSession();
  refreshNav(null);
}

export async function fetchMe() {
  if (!getToken()) return null;
  try {
    const d = await apiGet('/api/auth/me', { auth: true, timeout: 6000 });
    sessionStorage.setItem('bestariUser', JSON.stringify(d.user));
    refreshNav(d.user);
    return d.user;
  } catch {
    clearSession();
    return null;
  }
}

/** Label nav bertukar ikut sesi ("Akaun · Nama" / "Log masuk"). */
export function refreshNav(user) {
  const el = document.querySelector('.nav-login');
  if (!el) return;
  if (user) {
    el.textContent = 'Akaun · ' + (user.name || 'saya').split(' ')[0];
    el.href = 'akaun.html';
  } else {
    el.textContent = 'Log masuk';
    el.href = 'log-masuk.html';
  }
}

/** Pastikan halaman memerlukan sesi; hantar ke log masuk jika tiada. */
export async function requireUser({ admin = false } = {}) {
  const user = await fetchMe();
  if (!user) {
    location.replace(`log-masuk.html?next=${encodeURIComponent(location.pathname)}`);
    return null;
  }
  if (admin && user.role !== 'admin') {
    document.querySelector('main')?.replaceChildren(
      Object.assign(document.createElement('p'), { className: 'msg', textContent: 'Halaman ini untuk pentadbir sahaja.' }));
    return null;
  }
  return user;
}

export async function googleCredential(credential) {
  const r = await fetch(`${API_BASE}/api/auth/google`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }), signal: timeoutSignal(12000),
  });
  const data = await r.json().catch(() => ({}));
  if (data?.token) saveSession(data);
  return { status: r.status, data };
}

/** Pasang Google Identity Services pada butang/hos. */
export function initGoogle({ host, onSuccess, onError }) {
  if (!GOOGLE_CLIENT_ID) {
    onError?.('Google Sign-In belum dikonfigurasi — guna emel/password.');
    return false;
  }
  let tries = 0;
  const init = () => {
    if (!window.google?.accounts?.id) {
      if (++tries < 20) setTimeout(init, 300);
      else onError?.('Memuatkan Google Sign-In… cuba lagi sebentar.');
      return;
    }
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: async resp => {
        try {
          const { status, data } = await googleCredential(resp.credential);
          if (data?.token) { refreshNav(data.user); onSuccess?.(data); }
          else onError?.(data?.error || `Log masuk Google gagal (${status}).`);
        } catch { onError?.('Tidak dapat dihubungi pelayan. Cuba lagi sebentar lagi.'); }
      },
    });
    if (host) {
      window.google.accounts.id.renderButton(host, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill' });
    }
  };
  init();
  return true;
}

export function promptGoogle({ onError }) {
  if (!GOOGLE_CLIENT_ID) return onError?.('Google Sign-In belum dikonfigurasi.');
  if (!window.google?.accounts?.id) return onError?.('Memuatkan Google Sign-In… cuba lagi sebentar.');
  window.google.accounts.id.prompt(n => {
    if (n.isNotDisplayed() || n.isSkippedMoment())
      onError?.('Tetingkap Google tidak dipaparkan (popup disekat?).');
  });
}

export function toastError(err, fallback) {
  const m = err?.status === 429 ? err.message
    : (err?.message && err.message !== 'Failed to fetch' ? err.message : fallback);
  showToast(m);
  return m;
}
