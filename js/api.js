// Klien API + simpanan sesi. Semua halaman guna modul ini — tiada fetch berulang.
import { API_BASE, timeoutSignal } from './config.js';

export const TOKEN_KEY = 'bestariSessionToken';
export const USER_KEY = 'bestariUser';
export const ADMIN_KEY = 'bestariAdminToken';
// Sesi pengguna kekal 7 hari (localStorage) supaya tidak perlu log masuk setiap hari.
// Token admin kekal dalam sessionStorage — tamat apabila tab ditutup.
const saved = k => {
  try { return localStorage.getItem(k) || sessionStorage.getItem(k) || ''; } catch { return ''; }
};
export const getToken = () => saved(TOKEN_KEY) || '';
export const getAdminToken = () => sessionStorage.getItem(ADMIN_KEY) || '';
export const saveAdminToken = token => sessionStorage.setItem(ADMIN_KEY, token);
export const clearAdminToken = () => sessionStorage.removeItem(ADMIN_KEY);
export const getStoredUser = () => {
  try { return JSON.parse(saved(USER_KEY) || 'null'); } catch { return null; }
};
export function saveSession(data) {
  try {
    if (data?.token) localStorage.setItem(TOKEN_KEY, data.token);
    if (data?.user) localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  } catch {
    if (data?.token) sessionStorage.setItem(TOKEN_KEY, data.token);
    if (data?.user) sessionStorage.setItem(USER_KEY, JSON.stringify(data.user));
  }
}
export function clearSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {}
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}
export const authHeaders = extra => ({
  ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
  ...(extra || {}),
});

/** fetch JSON. Melempar Error dengan .status & mesej pelayan jika !ok. */
export async function api(path, { method = 'GET', body = null, auth = false, admin = false, timeout = 12000 } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (auth) Object.assign(headers, authHeaders());
  if (admin && getAdminToken()) headers['X-Admin-Token'] = getAdminToken();
  const r = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: timeoutSignal(timeout),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || data.message || `Ralat ${r.status}`);
    e.status = r.status; e.data = data;
    throw e;
  }
  return data;
}
export const apiGet = (path, opts) => api(path, { method: 'GET', ...(opts || {}) });
export const apiPost = (path, body, opts) => api(path, { method: 'POST', body, ...(opts || {}) });

export async function download(path, { auth = false, admin = false, filename = '' } = {}) {
  const headers = {};
  if (auth) Object.assign(headers, authHeaders());
  if (admin && getAdminToken()) headers['X-Admin-Token'] = getAdminToken();
  const r = await fetch(`${API_BASE}${path}`, { headers });
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    const e = new Error(data.error || data.message || `Ralat ${r.status}`);
    e.status = r.status;
    throw e;
  }
  const blob = await r.blob();
  const cd = r.headers.get('content-disposition') || '';
  const name = filename || (/filename="?([^";]+)"?/.exec(cd)?.[1] || 'bestari.csv');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

