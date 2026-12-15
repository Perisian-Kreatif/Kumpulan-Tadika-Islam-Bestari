// Sambung ke server.py. Jika server tidak aktif, guna data tempatan (fallback).
export const MCP_BASE = localStorage.getItem('mcpBase')
  || ((location.protocol === 'http:' || location.protocol === 'https:') ? location.origin : 'http://localhost:6765');
// Worker Cloudflare chatbot AI (NVIDIA) — tetapkan localStorage 'chatApiBase' selepas deploy,
// atau lalai akan diisi URL workers.dev dalam kod. Kosong = guna endpoint tempatan server.py.
const DEFAULT_CHAT_BASE = 'https://bestari-chatbot.bestari-perisian-2027.workers.dev';
const storedChatBase = (localStorage.getItem('chatApiBase') || '').replace(/\/$/, '');
const storedIsLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(storedChatBase);
// Override localhost (ujian wrangler dev) diabaikan pada hos bukan-lokal — elak telefon tersekat ke localhost sendiri
export const CHAT_API_BASE = (storedChatBase && !(storedIsLocal && !['localhost', '127.0.0.1'].includes(location.hostname)))
  ? storedChatBase : DEFAULT_CHAT_BASE;
// Google Sign-In: Client ID awam (bukan rahsia) — set localStorage 'googleClientId' atau isi lalai selepas daftar OAuth di Google Cloud Console.
export const GOOGLE_CLIENT_ID = localStorage.getItem('googleClientId') || '393154880413-7rjp5jijafslmb16nplhpq1t5o0uqgts4.apps.googleusercontent.com';
// AbortSignal.timeout tidak tersedia pada Safari lama — fallback AbortController
export const timeoutSignal = ms => {
  try { return AbortSignal.timeout(ms); }
  catch { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; }
};

export async function random(kind, fallback) {
  try {
    const r = await fetch(`${MCP_BASE}/api/random?type=${kind}`, { signal: timeoutSignal(2500) });
    return (await r.json()).text;
  } catch { return fallback[Math.floor(Math.random() * fallback.length)]; }
}
export async function ping() {
  try { return (await fetch(`${MCP_BASE}/api/health`, { signal: timeoutSignal(1500) })).ok; }
  catch { return false; }
}
export async function apiGet(path, fallback) {
  const bases = [...new Set([CHAT_API_BASE, MCP_BASE].filter(Boolean))]; // Worker (D1) dahulu, tempatan sandaran
  for (const base of bases) {
    try {
      const r = await fetch(`${base}${path}`, { signal: timeoutSignal(4000) });
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } catch { /* cuba asas seterusnya */ }
  }
  return fallback;
}
// Static Repo API (pilihan): set localStorage 'staticApiBase' ke URL folder repo statik.
export const STATIC_API_BASE = (localStorage.getItem('staticApiBase') || '').replace(/\/$/, '');
async function fetchEventsJson(url) {
  try {
    const r = await fetch(url, { signal: timeoutSignal(4000) });
    if (!r.ok) return [];
    const d = await r.json();
    return Array.isArray(d) ? d : (d.events || []);
  } catch { return []; }
}
export async function loadEvents() {
  if (STATIC_API_BASE) { const s = await fetchEventsJson(`${STATIC_API_BASE}/events.json`); if (s.length) return s; }
  const dyn = await apiGet('/api/events', []);
  if (dyn.length) return dyn;
  return STATIC_API_BASE ? [] : fetchEventsJson('static-api/events.json'); // fallback repo ini sendiri
}
// Penjejakan trafik sebenar: beacon ke Worker (IP/lokasi edge Cloudflare, tapis bot di pelayan).
// Sandaran: endpoint tempatan server.py bila Worker tidak dapat dihubungi.
function visitorId() {
  let id = null;
  try {
    id = localStorage.getItem('bestariVisitorId');
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
      localStorage.setItem('bestariVisitorId', id);
    }
  } catch { /* storan disekat — pelayan guna hash IP harian */ }
  return id || '';
}
export async function trackVisit(path) {
  const body = JSON.stringify({ path, visitor_id: visitorId() });
  const routes = [];
  if (CHAT_API_BASE) routes.push(`${CHAT_API_BASE}/api/track`);
  routes.push(`${MCP_BASE}/api/visit`);
  for (const url of [...new Set(routes)]) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: timeoutSignal(4000) });
      if (r.ok) return await r.json().catch(() => ({}));
    } catch { /* cuba laluan seterusnya */ }
  }
  return { counted: false };
}
export async function getStats() {
  if (CHAT_API_BASE) {
    try {
      const r = await fetch(`${CHAT_API_BASE}/api/stats`, { signal: timeoutSignal(4000) });
      if (r.ok) { const d = await r.json(); if (d && d.visitors_total !== undefined) return d; }
    } catch { /* fallback ke pelayan tempatan */ }
  }
  return apiGet('/api/stats', null);
}
export async function apiPost(path, body) {
  const bases = [...new Set([CHAT_API_BASE, MCP_BASE].filter(Boolean))];
  let lastErr = null;
  for (const base of bases) {
    try {
      const r = await fetch(`${base}${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: timeoutSignal(8000),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || data.message || `Ralat ${r.status}`);
      return data;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Ralat rangkaian');
}
