// Sambung ke server.py. Jika server tidak aktif, guna data tempatan (fallback).
export const MCP_BASE = localStorage.getItem('mcpBase') || 'http://localhost:6765';

export async function random(kind, fallback) {
  try {
    const r = await fetch(`${MCP_BASE}/api/random?type=${kind}`, { signal: AbortSignal.timeout(2500) });
    return (await r.json()).text;
  } catch { return fallback[Math.floor(Math.random() * fallback.length)]; }
}
export async function ping() {
  try { return (await fetch(`${MCP_BASE}/api/health`, { signal: AbortSignal.timeout(1500) })).ok; }
  catch { return false; }
}
export async function apiGet(path, fallback) {
  try {
    const r = await fetch(`${MCP_BASE}${path}`, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } catch { return fallback; }
}
export async function apiPost(path, body) {
  const r = await fetch(`${MCP_BASE}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(6000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || data.message || `Ralat ${r.status}`);
  return data;
}
