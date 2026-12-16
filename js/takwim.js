// Takwim persekolahan Kumpulan B (termasuk Selangor) — data kalendar dalam js/kalendar.js.
import { CUTI_SEKOLAH, CUTI_UMUM, cutiPada } from './kalendar.js';

const $ = s => document.querySelector(s);
const TZ = 'Asia/Kuala_Lumpur';
const pad = n => String(n).padStart(2, '0');
const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const keyOf = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const DOW_SHORT = ['Isn', 'Sel', 'Rab', 'Kha', 'Jum', 'Sab', 'Ahd']; // minggu bermula Isnin (Kumpulan B)
const DOW_LONG = ['Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu', 'Ahad'];

// Data kalendar (cuti sekolah + cuti umum Persekutuan/Selangor) diimport daripada js/kalendar.js.
const BREAKS = CUTI_SEKOLAH;

const grid = $('#tk-grid');
const monthEl = $('#tk-month');
const detailDate = $('#tk-detail-date');
const detailBadge = $('#tk-detail-badge');
const detailEvents = $('#tk-detail-events');
const detailDesc = $('#tk-detail-desc');
const prevBtn = $('#tk-prev');
const nextBtn = $('#tk-next');
if (!grid || !monthEl) throw new Error('Elemen takwim tidak lengkap');

const today = todayKey();
const [ty, tm] = today.split('-').map(Number);
const view = { y: ty, m: tm };
let selected = today;

function dayInfo(key) {
  const dow = new Date(`${key}T12:00:00Z`).getUTCDay(); // 0 Ahad … 6 Sabtu
  const weekend = dow === 0 || dow === 6;
  const hits = BREAKS.filter(r => key >= r.from && key <= r.to);
  const publics = cutiPada(key).map(c => ({ on: c.tarikh, title: c.nama, pendek: c.pendek }));
  let status;
  let cls;
  if (hits.length) {
    cls = hits[0].type;
    status = hits[0].type === 'umum' ? 'Cuti Perayaan' : 'Cuti Sekolah';
  } else if (publics.length) {
    cls = 'umum';
    status = 'Cuti Umum';
  } else if (weekend) {
    cls = 'weekend';
    status = 'Hujung Minggu';
  } else {
    cls = 'school';
    status = 'Hari Persekolahan';
  }
  return { dow, weekend, hits, publics, status, cls };
}

function describe(info) {
  if (info.hits.length) {
    const range = info.hits[0];
    return `${range.title} berlangsung dari ${range.from} hingga ${range.to}.`;
  }
  if (info.publics.length) return `${info.publics.map(p => p.title).join(' & ')} — cuti umum rasmi.`;
  if (info.weekend) return 'Hujung minggu (Sabtu–Ahad) bagi sekolah Kumpulan B.';
  const note = 'Hari persekolahan seperti biasa (Isnin–Jumaat).';
  return selected >= '2028-01-01'
    ? `${note} Tarikh cuti penggal 2028–2030 belum diumumkan KPM.`
    : note;
}

function renderDetail() {
  const info = dayInfo(selected);
  detailDate.textContent = new Intl.DateTimeFormat('ms-MY', {
    timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date(`${selected}T12:00:00+08:00`));
  detailBadge.textContent = info.status + (selected === today ? ' · Hari ini' : '');
  detailBadge.className = 'tk-badge' + (info.cls === 'cuti' ? ' cuti' : '') + (info.cls === 'weekend' ? ' weekend' : '');

  const items = [];
  for (const hit of info.hits) items.push(hit.title);
  for (const pub of info.publics) {
    const text = `${pub.title} (cuti umum)`;
    if (!items.includes(text)) items.push(text);
  }
  if (!items.length) {
    items.push(info.weekend ? 'Tiada acara — hujung minggu.' : 'Tiada cuti atau acara khas pada hari ini.');
  }
  detailEvents.replaceChildren(...items.map(text => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  }));
  detailDesc.textContent = describe(info);
}

function render() {
  const { y, m } = view;
  monthEl.textContent = new Intl.DateTimeFormat('ms-MY', { month: 'long', year: 'numeric' })
    .format(new Date(Date.UTC(y, m - 1, 1)));
  prevBtn.disabled = y === 2025 && m === 1;
  nextBtn.disabled = y === 2030 && m === 12;

  const frag = document.createDocumentFragment();
  DOW_SHORT.forEach((short, i) => {
    const head = document.createElement('div');
    head.className = 'tk-dow';
    head.setAttribute('role', 'columnheader');
    head.title = DOW_LONG[i];
    head.textContent = short;
    frag.append(head);
  });

  // Isnin = lajur pertama: offset = (dow + 6) % 7
  const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const offset = (firstDow + 6) % 7;
  for (let i = 0; i < offset; i++) {
    const blank = document.createElement('span');
    blank.className = 'tk-day blank';
    blank.setAttribute('aria-hidden', 'true');
    frag.append(blank);
  }

  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  for (let d = 1; d <= days; d++) {
    const key = keyOf(y, m, d);
    const info = dayInfo(key);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tk-day'
      + (info.cls === 'cuti' || info.cls === 'umum' ? ' off' : '')
      + (info.weekend ? ' weekend' : '')
      + (key === today ? ' today' : '')
      + (key === selected ? ' active' : '');
    const shortLabel = info.hits[0]?.short || info.publics[0]?.pendek || '';
    btn.setAttribute('aria-label', `${d} haribulan — ${info.status}${shortLabel ? `, ${shortLabel}` : ''}`);

    const dateNum = document.createElement('span');
    dateNum.className = 'tk-date';
    dateNum.textContent = d;
    btn.append(dateNum);

    if (key === today) {
      const pill = document.createElement('span');
      pill.className = 'tk-today-pill';
      pill.textContent = 'Hari ini';
      btn.append(pill);
    }

    if (shortLabel) {
      const label = document.createElement('span');
      label.className = 'tk-times';
      label.textContent = shortLabel;
      btn.append(label);
    }

    btn.addEventListener('click', () => {
      selected = key;
      render();
      renderDetail();
    });
    frag.append(btn);
  }
  grid.replaceChildren(frag);
  computeStats();
}

const statSchool = $('#tk-stat-school');
const statYear = $('#tk-stat-year');
const statNextSchool = $('#tk-stat-nextschool');
const statNextHoliday = $('#tk-stat-nextholiday');
const statNote = $('#tk-stat-note');
const addDays = (key, n) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
const longDate = key => new Intl.DateTimeFormat('ms-MY', {
  timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
}).format(new Date(`${key}T12:00:00+08:00`));

function computeStats() {
  if (!statSchool) return;
  const y = view.y;
  let school = 0;
  for (let m = 1; m <= 12; m++) {
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (let d = 1; d <= days; d++) if (dayInfo(keyOf(y, m, d)).cls === 'school') school++;
  }
  statSchool.textContent = school;
  statYear.textContent = y;

  let cursor = today;
  let guard = 0;
  while (dayInfo(cursor).cls !== 'school' && guard++ < 370) cursor = addDays(cursor, 1);
  const diffSchool = dayDiff(cursor, today);
  statNextSchool.textContent = diffSchool === 0 ? 'Hari ini' : `${diffSchool} hari`;
  const parts = [`Sekolah seterusnya: ${longDate(cursor)}`];

  const infoToday = dayInfo(today);
  if (infoToday.hits.length) {
    const r = infoToday.hits[0];
    const left = dayDiff(r.to, today);
    statNextHoliday.textContent = left === 0 ? 'Hari terakhir' : `${left} hari`;
    parts.push(`Sedang cuti: ${r.title} hingga ${longDate(r.to)}`);
  } else if (infoToday.publics.length) {
    statNextHoliday.textContent = 'Hari ini';
    parts.push(`Cuti umum hari ini: ${infoToday.publics.map(p => p.title).join(' & ')}`);
  } else {
    const future = [
      ...BREAKS.filter(r => r.from > today).map(r => ({ on: r.from, title: r.title })),
      ...CUTI_UMUM.filter(c => c.tarikh > today).map(c => ({ on: c.tarikh, title: c.nama })),
    ].sort((a, b) => (a.on < b.on ? -1 : 1));
    if (future.length) {
      statNextHoliday.textContent = `${dayDiff(future[0].on, today)} hari`;
      parts.push(`Cuti seterusnya: ${future[0].title} — ${longDate(future[0].on)}`);
    } else {
      statNextHoliday.textContent = '—';
    }
  }
  if (statNote) statNote.textContent = parts.join(' · ');
}

function shiftMonth(delta) {
  let { y, m } = view;
  m += delta;
  if (m < 1) { m = 12; y--; }
  if (m > 12) { m = 1; y++; }
  view.y = y; view.m = m;
  render();
}

prevBtn.addEventListener('click', () => shiftMonth(-1));
nextBtn.addEventListener('click', () => shiftMonth(1));
const goToday = () => {
  selected = today;
  view.y = ty; view.m = tm;
  render();
  renderDetail();
  $('#tk-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};
$('#tk-hero-today')?.addEventListener('click', goToday);

render();
renderDetail();
