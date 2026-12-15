const h = (t, a = {}, ...k) => {
  const e = document.createElement(t);
  for (const [n, v] of Object.entries(a)) {
    if (n === 'dataset') Object.assign(e.dataset, v); else e[n] = v;
  }
  e.append(...k.filter(Boolean)); return e;
};
const LABEL = { taska: 'Taska', tadika: 'Tadika' };
const AUD = { ibu_bapa: 'Ibu bapa', guru: 'Guru', umum: 'Umum' };
const MONTHS = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
const empty = text => h('p', { className: 'empty' }, text);

export function branches(el, list, filter) {
  if (!el) return;
  el.replaceChildren(...list.filter(b => filter === 'semua' || b.types.includes(filter)).map(b => h('article', { className: 'card' },
    ...b.types.map(t => h('span', { className: 'tag ' + t }, LABEL[t])),
    h('h3', {}, b.name), h('p', {}, b.address),
    h('small', {}, b.reg ? `Pendaftaran: ${b.reg}` : 'No. pendaftaran: sila tanya cawangan'),
    h('small', {}, `Sejak ${b.since}`),
    h('button', { className: 'btn sm', dataset: { branch: b.name } }, 'Daftar di cawangan ini'))));
}
export function timeline(el, list) {
  if (!el) return;
  el.replaceChildren(...[...list].sort((a, b) => a.since - b.since).map(b =>
    h('div', { className: 't-row' },
      h('span', { className: 't-year' }, String(b.since)),
      h('div', {},
        h('b', {}, b.name),
        h('small', {}, [...b.types.map(t => LABEL[t] || t), b.reg || 'Pendaftaran: sila tanya cawangan'].join(' · '))))));
}
export function programs(el, list) {
  if (!el) return;
  el.replaceChildren(...list.map(p => h('article', { className: 'card prog ' + p.color },
    h('h3', {}, p.title), h('small', {}, p.age), h('ul', {}, ...p.points.map(x => h('li', {}, x))))));
}
export function events(el, list) {
  if (!el) return;
  if (!list.length) return el.replaceChildren(empty('Belum ada event semasa. Event akan dipaparkan di sini tidak lama lagi.'));
  el.replaceChildren(...list.map(e => {
    const d = (e.event_date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const dateBox = h('div', { className: 'event-date' },
      h('b', {}, d ? String(+d[3]) : '—'), h('span', {}, d ? MONTHS[+d[2] - 1] : (e.event_date || '')));
    return h('article', { className: 'card event-card' }, dateBox,
      h('div', {},
        h('span', { className: 'tag aud' }, AUD[e.audience] || e.audience || 'Umum'),
        h('h3', {}, e.title),
        h('small', {}, [e.time_text, e.branch].filter(Boolean).join(' · ')),
        e.description ? h('p', {}, e.description) : null));
  }));
}
export function bulletins(el, list) {
  if (!el) return;
  if (!list.length) return el.replaceChildren(empty('Belum ada buletin untuk kategori ini.'));
  el.replaceChildren(...list.map(b => {
    const tpl = b.template || (b.pinned ? 'penting' : b.audience === 'guru' ? 'guru' : b.audience === 'ibu_bapa' ? 'ibu_bapa' : 'umum');
    return h('article', { className: 'card bulletin tpl-' + tpl + (b.pinned ? ' pinned' : '') },
    (b.pinned || tpl === 'penting') ? h('span', { className: 'pin' }, 'PENTING') : null,
    h('span', { className: 'tag aud' }, tpl === 'event' ? 'Event' : AUD[b.audience] || b.audience || 'Umum'),
    h('h3', {}, b.title), h('p', {}, b.body),
    h('small', {}, (b.created_at || '').slice(0, 10)));}));
}
export function jobs(el, list) {
  if (!el) return;
  if (!list.length) return el.replaceChildren(empty('Tiada jawatan kosong pada masa ini.'));
  el.replaceChildren(...list.map(j => h('article', { className: 'card' },
    j.employment_type ? h('span', { className: 'tag aud' }, j.employment_type) : null,
    h('h3', {}, j.title), h('small', {}, j.branch || 'Sila tanya cawangan'),
    j.description ? h('p', {}, j.description) : null,
    j.closing_date ? h('small', { className: 'closing' }, `Tarikh tutup: ${j.closing_date}`) : null,
    h('button', { className: 'btn sm alt', dataset: { job: j.title } }, 'Mohon jawatan ini'))));
}
export function reviews(el, list) {
  if (!el) return;
  if (!list.length) return el.replaceChildren(empty('Belum ada ulasan diluluskan. Jadilah yang pertama berkongsi pengalaman anda.'));
  el.replaceChildren(...list.map(r => h('article', { className: 'card' },
    h('span', { className: 'stars', 'aria-label': `Penilaian ${r.rating} daripada 5` }, '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating)),
    h('h3', {}, r.name), h('small', {}, [r.branch, (r.created_at || '').slice(0, 10)].filter(Boolean).join(' · ')),
    h('p', {}, r.text))));
}
