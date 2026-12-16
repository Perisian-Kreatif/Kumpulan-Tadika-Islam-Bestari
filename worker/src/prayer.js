// Waktu solat Kuala Langat (Zon 3) — data offline 2026–2027.
// Dijana daripada Takwim Waktu Solat Negeri Selangor (Jabatan Mufti Negeri Selangor).
import { PRAYER_META, PRAYER_DAYS } from "./prayer-times.js";

const MYT = "Asia/Kuala_Lumpur";
const PRAYER_KEYS = ["subuh", "zohor", "asar", "maghrib", "isya"];
const DAY_NAMES = ["Ahad", "Isnin", "Selasa", "Rabu", "Khamis", "Jumaat", "Sabtu"];
const MONTH_NAMES = ["Januari", "Februari", "Mac", "April", "Mei", "Jun",
  "Julai", "Ogos", "September", "Oktober", "November", "Disember"];
const MONTH_ALIASES = {
  jan: 1, januari: 1, feb: 2, februari: 2, mac: 3, mar: 3, apr: 4, april: 4,
  mei: 5, may: 5, jun: 6, jul: 7, julai: 7, ogo: 8, ogos: 8, aug: 8,
  sep: 9, september: 9, okt: 10, oktober: 10, oct: 10, nov: 11, november: 11,
  dis: 12, disember: 12, dec: 12,
};

const ymdFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: MYT, year: "numeric", month: "2-digit", day: "2-digit",
});
const hmFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: MYT, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function todayMy(now = new Date()) {
  const p = Object.fromEntries(ymdFmt.formatToParts(now).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

function localMinutes(now) {
  const [h, m] = hmFmt.format(now).split(":").map(Number);
  return h * 60 + m;
}

function fmt12(value) {
  const [h, m] = value.split(":").map(Number);
  const suffix = h < 12 ? "AM" : "PM";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function dateLabel(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const weekday = DAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday}, ${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

function parseDate(text, base) {
  const t = text.toLowerCase();
  if (/\besok\b/.test(t)) return addDays(base, 1);
  if (/\bsemalam\b|\bkelmarin\b/.test(t)) return addDays(base, -1);
  if (/\bhari ini\b|\bhari ni\b|\btoday\b/.test(t)) return base;

  let m = t.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;

  m = t.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (m) {
    let year = m[3] ? Number(m[3]) + (m[3].length === 2 ? 2000 : 0) : Number(base.slice(0, 4));
    const month = Number(m[2]);
    if (!m[3] && month < Number(base.slice(5, 7)) && Number(base.slice(5, 7)) - month >= 6) year += 1;
    return `${year}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }

  m = t.match(/\b(\d{1,2})\s+([a-z]+)\s*(\d{4})?\b/);
  if (m && MONTH_ALIASES[m[2]]) {
    let year = m[3] ? Number(m[3]) : Number(base.slice(0, 4));
    const month = MONTH_ALIASES[m[2]];
    if (!m[3] && month < Number(base.slice(5, 7)) && Number(base.slice(5, 7)) - month >= 6) year += 1;
    return `${year}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}

function nextPrayer(dayData, now) {
  const nowMin = localMinutes(now);
  for (const key of PRAYER_KEYS) {
    const value = dayData.times[key];
    const [h, m] = value.split(":").map(Number);
    if (h * 60 + m > nowMin) return { key, value, tomorrow: false };
  }
  const next = day(addDays(dayData.date, 1));
  return { key: "subuh", value: (next || dayData).times.subuh, tomorrow: true };
}

export function day(dateStr, now = new Date()) {
  const key = dateStr || todayMy(now);
  const values = PRAYER_DAYS[key];
  if (!values) return null;
  return {
    date: key,
    state: PRAYER_META.negeri,
    district: PRAYER_META.daerah,
    zone: PRAYER_META.zon,
    times: Object.fromEntries(PRAYER_META.waktu.map((k, i) => [k, values[i]])),
    labels: Object.fromEntries(PRAYER_META.waktu.map((k, i) => [k, PRAYER_META.label[i]])),
    estimated: (PRAYER_META.anggaran || []).includes(key),
    source: PRAYER_META.sumber,
    years: PRAYER_META.tahun,
  };
}

export function answer(message, now = new Date()) {
  const t = (message || "").toLowerCase();
  const keywords = ["waktu solat", "solat", "azan", "subuh", "imsak", "syuruq", "zohor",
    "zuhr", "asar", "maghrib", "isya", "isyraq", "dhuha", "berbuka", "sahur"];
  if (!keywords.some(k => t.includes(k))) return null;

  const base = todayMy(now);
  const target = parseDate(t, base) || base;
  const d = day(target, now);
  if (!d) {
    const years = PRAYER_META.tahun || [];
    const span = years.length ? `${years[0]}–${years[years.length - 1]}` : "2026–2027";
    return `Maaf, data waktu solat yang saya ada hanya untuk ${span} (Kuala Langat, Zon 3). ` +
      "Sila rujuk laman JAKIM untuk tarikh itu.";
  }

  const times = d.times;
  const lines = [
    `Waktu solat Kuala Langat — ${dateLabel(target)}`,
    `Imsak ${fmt12(times.imsak)} · Subuh ${fmt12(times.subuh)} · Syuruq ${fmt12(times.syuruq)}`,
    `Zohor ${fmt12(times.zohor)} · Asar ${fmt12(times.asar)}`,
    `Maghrib ${fmt12(times.maghrib)} · Isya ${fmt12(times.isya)}`,
  ];
  if (target === base) {
    const n = nextPrayer(d, now);
    const label = d.labels[n.key] || n.key;
    lines.push(`Seterusnya: ${label} ${n.tomorrow ? "esok" : "hari ini"}, ${fmt12(n.value)}.`);
  }
  if (d.estimated) lines.push("Nota: waktu untuk tarikh ini adalah anggaran.");
  return lines.join("\n");
}
