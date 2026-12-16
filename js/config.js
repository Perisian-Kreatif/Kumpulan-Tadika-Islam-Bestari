// ============================================================================
// KONFIGURASI — satu-satunya tempat untuk URL API & Google Client ID.
// ============================================================================
// Lokal  : API = origin semasa (server.py).
// Produksi: jika frontend dihos berasingan (GitHub Pages / Cloudflare Pages),
//           API dihalakan ke Worker di bawah. Boleh override tanpa ubah kod:
//           localStorage.setItem('bestariApiBase', 'https://…')
export const WORKER_API_BASE = "https://bestari-chatbot.bestari-perisian-2027.workers.dev";
export const GOOGLE_CLIENT_ID =
  localStorage.getItem("googleClientId") ||
  "393154880413-7rjp5jjafslmb16nplhpq1t5o0uqgts4.apps.googleusercontent.com";
export const APP_NAME = "Bestari";

export function resolveApiBase() {
  const stored = (localStorage.getItem("bestariApiBase") || "").replace(/\/$/, "");
  if (stored) return stored;
  if (location.protocol === "file:") return "http://localhost:6765";
  const host = location.hostname;
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return location.origin;
  return WORKER_API_BASE || location.origin;
}

export const API_BASE = resolveApiBase();

// AbortSignal.timeout tidak ada pada Safari lama — fallback AbortController.
export const timeoutSignal = ms => {
  try { return AbortSignal.timeout(ms); }
  catch { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; }
};
