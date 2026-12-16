// Penjejakan pelawat, statistik ringkas dan log ralat pelayar.
import { apiGet, apiPost } from './api.js';

function visitorId() {
  try {
    let id = localStorage.getItem('bestariVisitorId');
    if (!id) {
      id = crypto.randomUUID ? crypto.randomUUID() : 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      localStorage.setItem('bestariVisitorId', id);
    }
    return id;
  } catch { return ''; }
}

export async function trackVisit(path = location.pathname) {
  try { return await apiPost('/api/track', { path, visitor_id: visitorId() }, { timeout: 4000 }); }
  catch { return { counted: false }; }
}

export async function getStats() {
  try { return await apiGet('/api/stats', { timeout: 4000 }); } catch { return null; }
}

export async function updateVisitorCounters() {
  const s = await getStats();
  if (!s) return;
  for (const [id, value] of [['#visitor-today', s.visitors_today], ['#visitor-total', s.visitors_total], ['#visitor-total-2', s.visitors_total]]) {
    const el = document.querySelector(id);
    if (el && value !== undefined) el.textContent = Number(value).toLocaleString('ms-MY');
  }
}

export function installErrorLogging() {
  addEventListener('error', e => apiPost('/api/log', { message: e.message, source: location.pathname }).catch(() => {}));
  addEventListener('unhandledrejection', e => apiPost('/api/log', { message: String(e.reason), source: location.pathname }).catch(() => {}));
}

export function installMonitor() {
  trackVisit().catch(() => {});
  updateVisitorCounters().catch(() => {});
  installErrorLogging();
}
