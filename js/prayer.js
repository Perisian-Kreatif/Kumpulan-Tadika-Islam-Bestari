// Waktu solat — badge terapung di kiri skrin + panel tengah.
// Data 2026–2027 dibundel; tiada API luar atau kos.
import { apiGet } from './api.js';

const TZ = 'Asia/Kuala_Lumpur';
const ORDER = ['imsak', 'subuh', 'syuruq', 'zohor', 'asar', 'maghrib', 'isya'];
const PRAYERS = ['subuh', 'zohor', 'asar', 'maghrib', 'isya'];
const LABELS = { imsak: 'Imsak', subuh: 'Subuh', syuruq: 'Syuruq', zohor: 'Zohor', asar: 'Asar', maghrib: 'Maghrib', isya: 'Isya' };
const DAYS = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
const MONTHS = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];

const pad = n => String(n).padStart(2, '0');
const todayMy = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const addDays = (key, n) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const fmt12 = v => {
  const [h, m] = v.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
};
const dateLabel = key => {
  const [y, m, d] = key.split('-').map(Number);
  const day = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${day}, ${d} ${MONTHS[m - 1]} ${y}`;
};
// Malaysia = UTC+8 sepanjang tahun. Tukar waktu solat tempatan kepada cap masa mutlak.
const stamp = (key, time) => {
  const [y, m, d] = key.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return Date.UTC(y, m - 1, d, h - 8, mi, 0);
};
const hms = ms => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
};

/* ---------- Data: satu cache ---------- */
let bundledPromise;
const bundled = () => (bundledPromise ||= (async () => {
  for (const url of ['data/prayer-times.json', '/data/prayer-times.json']) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch { /* cuba laluan seterusnya */ }
  }
  return null;
})());
const cache = new Map();

async function dayData(date) {
  if (cache.has(date)) return cache.get(date);
  let out = null;
  try {
    const d = await apiGet(`/api/prayer-times?date=${date}`, { timeout: 5000 });
    if (d?.times) out = d;
  } catch { /* fallback ke fail data dibundel */ }
  if (!out) {
    const source = await bundled();
    const values = source?.hari?.[date];
    if (values) {
      out = {
        date,
        times: Object.fromEntries(source.waktu.map((k, i) => [k, values[i]])),
        estimated: (source.anggaran || []).includes(date),
        source: source.sumber,
      };
    }
  }
  if (!out) {
    // Sandaran terakhir: data berjaya dimuat pada lawatan sebelum ini.
    try {
      const saved = JSON.parse(localStorage.getItem(`bestariPrayer:${date}`) || 'null');
      if (saved?.times) out = saved;
    } catch { /* stor tempatan tidak tersedia */ }
  }
  if (out) {
    cache.set(date, out);
    try { localStorage.setItem(`bestariPrayer:${date}`, JSON.stringify(out)); } catch {}
  }
  return out;
}

/* ---------- Badge terapung & panel tengah ---------- */
const dock = document.querySelector('#prayer-dock');
const fab = document.querySelector('#prayer-fab');
const panel = document.querySelector('#prayer-panel');
const backdrop = document.querySelector('#prayer-backdrop');
const closeBtn = document.querySelector('#prayer-close');
const previewEl = document.querySelector('#prayer-preview');
const tabName = document.querySelector('#prayer-tab-name');
const tabCount = document.querySelector('#prayer-tab-count');
const dateEl = document.querySelector('#prayer-date');
const nextKicker = document.querySelector('#prayer-next-kicker');
const nextName = document.querySelector('#prayer-next-name');
const nextTime = document.querySelector('#prayer-next-time');
const countEl = document.querySelector('#prayer-countdown');
const listEl = document.querySelector('#prayer-times-list');
const sourceEl = document.querySelector('#prayer-source');

if (dock && fab && panel && closeBtn) {
  let open = false;
  let today = null;
  let tomorrow = null;
  let timer = null;
  let loading = false;
  let lastNext = '';
  let hintTimer = null;

  // Hint pertama kali sahaja — hilang sebaik panel dibuka atau selepas 6 saat.
  const hideHint = () => {
    fab.classList.remove('hint-on');
    clearTimeout(hintTimer);
    try { localStorage.setItem('bestariPrayerHint', '1'); } catch {}
  };
  const showHintOnce = () => {
    try { if (localStorage.getItem('bestariPrayerHint')) return; } catch {}
    fab.classList.add('hint-on');
    hintTimer = setTimeout(hideHint, 6000);
  };

  const setOpen = (value, { focus = true } = {}) => {
    if (value) hideHint();
    open = value;
    document.body.classList.toggle('prayer-open', value);
    fab.setAttribute('aria-expanded', String(value));
    panel.setAttribute('aria-hidden', String(!value));
    panel.inert = !value;
    if (value && focus) closeBtn.focus({ preventScroll: true });
    if (!value && focus && fab.offsetParent !== null) fab.focus({ preventScroll: true });
  };

  const currentNext = () => {
    if (!today?.times) return null;
    const now = Date.now();
    for (const key of PRAYERS) {
      const at = stamp(today.date, today.times[key]);
      if (at > now) return { key, at, tomorrow: false, day: today };
    }
    if (tomorrow?.times) {
      return { key: 'subuh', at: stamp(tomorrow.date, tomorrow.times.subuh), tomorrow: true, day: tomorrow };
    }
    return null;
  };

  const renderPanel = next => {
    if (!today || !next) return;
    dateEl.textContent = dateLabel(today.date) + (today.estimated ? ' · anggaran' : '');
    nextKicker.textContent = next.tomorrow ? 'Seterusnya · esok' : 'Seterusnya';
    nextName.textContent = LABELS[next.key];
    nextTime.textContent = fmt12(next.day.times[next.key]);
    countEl.textContent = hms(next.at - Date.now());
    const nowMs = Date.now();
    let activeKey = 'isya';
    for (const k of PRAYERS) if (stamp(today.date, today.times[k]) <= nowMs) activeKey = k;
    listEl.replaceChildren(...ORDER.map(key => {
      const item = document.createElement('div');
      item.className = 'prayer-time' + (key === next.key && !next.tomorrow ? ' next' : '') + (key === activeKey ? ' active' : '');
      const label = document.createElement('span');
      label.textContent = LABELS[key];
      const value = document.createElement('b');
      value.textContent = fmt12(today.times[key]);
      item.append(label, value);
      return item;
    }));
    sourceEl.textContent = `Sumber: Takwim Waktu Solat Selangor (Zon 3) · 2026–2027${today.estimated ? ' · sebahagian tarikh adalah anggaran' : ''}`;
  };

  const tick = () => {
    if (!today) return;
    if (todayMy() !== today.date) { init(); return; }
    const next = currentNext();
    if (!next) return;
    const left = hms(next.at - Date.now());
    countEl.textContent = left;
    if (previewEl) previewEl.textContent = `${LABELS[next.key]} · ${left}`;
    const nowMs = Date.now();
    let activeKey = 'isya';
    let activeAt = stamp(today.date, today.times.isya) - 86400000;
    for (const key of PRAYERS) {
      const at = stamp(today.date, today.times[key]);
      if (at <= nowMs) { activeKey = key; activeAt = at; }
    }
    if (tabName) tabName.textContent = LABELS[activeKey];
    if (tabCount) {
      const elapsed = Math.max(0, Math.floor((nowMs - activeAt) / 1000));
      tabCount.textContent = `${pad(Math.floor(elapsed / 3600))}:${pad(Math.floor(elapsed / 60) % 60)}:${pad(elapsed % 60)}`;
    }

    const sig = `${next.key}|${next.tomorrow}|${next.day.date}`;
    if (sig !== lastNext) {
      lastNext = sig;
      renderPanel(next);
      const when = next.tomorrow ? 'esok ' : '';
      const label = `Waktu Solat ${LABELS[activeKey]}. Seterusnya ${LABELS[next.key]} ${when}pada ${fmt12(next.day.times[next.key])}`;
      fab.setAttribute('aria-label', `${label}. Buka panel.`);
      fab.title = `${label}. Klik untuk lihat semua waktu.`;
    }
    if (open) renderPanelTimesOnly(next);
  };

  // Kemas kini penanda "seterusnya" tanpa membina semula senarai setiap saat.
  const renderPanelTimesOnly = next => {
    countEl.textContent = hms(next.at - Date.now());
    nextKicker.textContent = next.tomorrow ? 'Seterusnya · esok' : 'Seterusnya';
    nextName.textContent = LABELS[next.key];
    nextTime.textContent = fmt12(next.day.times[next.key]);
  };

  const init = async () => {
    if (loading) return;
    loading = true;
    fab.hidden = false; // badge kelihatan serta-merta, countdown diisi sebaik data tiba
    const key = todayMy();
    const [a, b] = await Promise.all([dayData(key), dayData(addDays(key, 1))]);
    loading = false;
    if (!a?.times) {
      setTimeout(() => init(), 15000);
      return;
    }
    today = a;
    tomorrow = b;
    fab.hidden = false;
    lastNext = '';
    if (open) setOpen(true, { focus: false });
    showHintOnce();
    tick();
    clearInterval(timer);
    timer = setInterval(tick, 1000);
  };

  fab.addEventListener('click', () => setOpen(!open));
  closeBtn.addEventListener('click', () => setOpen(false));
  backdrop?.addEventListener('click', () => setOpen(false));
  document.querySelector('#chat-fab')?.addEventListener('click', () => setOpen(false, { focus: false }));
  document.addEventListener('pointerdown', e => {
    if (!open) return;
    if (panel.contains(e.target) || dock.contains(e.target)) return;
    const hadFocus = panel.contains(document.activeElement);
    setOpen(false, { focus: hadFocus });
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && open) setOpen(false);
  });
  // Kekalkan fokus dalam dialog semasa terbuka (hanya butang tutup boleh difokus).
  panel.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || !open) return;
    e.preventDefault();
    closeBtn.focus({ preventScroll: true });
  });

  init();
}
