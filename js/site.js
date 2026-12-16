// Halaman kandungan awam: tentang, cawangan, program, papan, kerjaya, ulasan, hubungi.
import { apiGet, apiPost } from './api.js';
import * as view from './render.js';
import { showToast } from './ui.js';

const $ = s => document.querySelector(s);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let data = null;
async function content() {
  if (data) return data;
  try { data = await apiGet('/api/content', { timeout: 5000 }); }
  catch { data = await fetch('data/branches.json').then(r => r.ok ? r.json() : null).catch(() => null); }
  return data || (data = { branches: [], programs: [], quotes: [], activities: [] });
}

async function list(path, fallbackPath) {
  try { return await apiGet(path, { timeout: 5000 }); }
  catch {
    if (!fallbackPath) return [];
    return fetch(fallbackPath).then(r => r.ok ? r.json() : []).catch(() => []);
  }
}

// ---- cawangan / program / sejarah
if ($('#branches') || $('#programs') || $('#timeline-list') || $('#review-branch')) {
  const d = await content();
  if ($('#programs')) view.programs($('#programs'), d.programs);
  if ($('#timeline-list')) view.timeline($('#timeline-list'), d.branches);
  const sel = $('#review-branch');
  if (sel) for (const b of d.branches) {
    const o = document.createElement('option');
    o.textContent = b.name; o.value = b.name; sel.append(o);
  }
  if ($('#branches')) {
    let filter = 'semua';
    const draw = () => view.branches($('#branches'), d.branches, filter);
    draw();
    document.querySelectorAll('.chip[data-f]').forEach(c => c.addEventListener('click', () => {
      filter = c.dataset.f;
      document.querySelectorAll('.chip[data-f]').forEach(x => x.setAttribute('aria-pressed', String(x === c)));
      draw();
    }));
  }
}

// ---- papan pengumuman: event, buletin (tapis audien), jjawatan
if ($('#events-list')) view.events($('#events-list'), await list('/api/events', 'static-api/events.json'));
if ($('#jobs-list')) view.jobs($('#jobs-list'), await list('/api/jobs', 'static-api/jobs.json'));
const loadBulletins = async aud => {
  const el = $('#bulletins-list');
  if (el) view.bulletins(el, await list('/api/bulletins' + (aud ? `?audience=${aud}` : ''), 'static-api/bulletins.json'));
};
if ($('#bulletins-list')) await loadBulletins('');
document.querySelectorAll('.aud-chip').forEach(c => c.addEventListener('click', () => {
  document.querySelectorAll('.aud-chip').forEach(x => x.setAttribute('aria-pressed', String(x === c)));
  loadBulletins(c.dataset.aud);
}));

// ---- ulasan ibu bapa
if ($('#reviews-list')) view.reviews($('#reviews-list'), await list('/api/reviews'));
const reviewForm = $('#review-form');
reviewForm?.addEventListener('submit', async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  const btn = e.target.querySelector('button[type=submit]');
  if (btn) { btn.disabled = true; btn.dataset.label ||= btn.textContent; btn.textContent = 'Menghantar…'; }
  try {
    const r = await apiPost('/api/review', f);
    $('#rev-msg').textContent = r.message;
    e.target.reset();
    showToast('Terima kasih! Ulasan anda menunggu kelulusan.');
  } catch (err) {
    $('#rev-msg').textContent = err.message || 'Maaf, ulasan tidak dapat dihantar sekarang.';
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = btn.dataset.label; }
  }
});

// ---- borang pertanyaan pendaftaran
const enquiry = $('#enquiry');
if (enquiry) {
  const preBranch = sessionStorage.getItem('bestariBranch');
  if (preBranch) { $('#enq-branch').value = preBranch; sessionStorage.removeItem('bestariBranch'); }
  const preNote = sessionStorage.getItem('bestariNote');
  if (preNote) { enquiry.querySelector('textarea[name=note]').value = preNote; sessionStorage.removeItem('bestariNote'); }

  enquiry.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, btn = $('#enq-btn');
    const f = Object.fromEntries(new FormData(form));
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = 'Menghantar…';
    try {
      const r = await apiPost('/api/enquiry', f);
      form.reset();
      $('#enq-msg').textContent = `${r.message} (No. rujukan: #${r.id})`;
      showToast('Pertanyaan anda telah diterima. Terima kasih!');
    } catch (err) {
      $('#enq-msg').textContent = err.message || 'Maaf, pertanyaan tidak dapat dihantar. Sila cuba lagi.';
    } finally { btn.disabled = false; btn.textContent = label; }
  });
}

// ---- klik cawangan / jawatan -> halaman hubungi dengan isian awal
document.addEventListener('click', e => {
  const branch = e.target.closest('[data-branch]');
  const job = e.target.closest('[data-job]');
  if (branch) {
    sessionStorage.setItem('bestariBranch', branch.dataset.branch);
    location.href = 'hubungi.html';
  } else if (job) {
    sessionStorage.setItem('bestariNote', `Saya ingin memohon jawatan: ${job.dataset.job}. `);
    location.href = 'hubungi.html';
  }
});
