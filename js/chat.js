// Pembantu Bestari — jawapan peraturan (percuma) melalui API yang sama.
import { apiPost } from './api.js';

const fab = document.querySelector('#chat-fab');
const panel = document.querySelector('#chat-panel');
const msgs = document.querySelector('#chat-msgs');
const chips = document.querySelector('#chat-chips');
const form = document.querySelector('#chat-form');
const input = document.querySelector('#chat-input');
const sendBtn = document.querySelector('#chat-send');
const dot = document.querySelector('#chat-dot');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let welcomed = false, busy = false, closeTimer = null;
let lastQuestion = '';

const scrollDown = () => msgs.scrollTo({ top: msgs.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' });

function addMsg(text, who = 'bot', { feedback = true } = {}) {
  const row = document.createElement('div');
  row.className = 'msg-row ' + who;
  if (who === 'bot') {
    const av = document.createElement('span');
    av.className = 'avatar'; av.setAttribute('aria-hidden', 'true'); av.textContent = 'B';
    row.append(av);
  }
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;
  const time = document.createElement('div');
  time.className = 'msg-time';
  time.textContent = new Date().toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit', hour12: true })
    .replace(/\bPTG\b/g, 'PM').replace(/\bPG\b/g, 'AM');
  bubble.append(time);
  if (who === 'bot' && text && feedback) {
    const fb = document.createElement('div');
    fb.className = 'chat-feedback';
    for (const [rating, label] of [['up', '👍 Bagus'], ['down', '👎 Kurang']]) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.addEventListener('click', async () => {
        fb.querySelectorAll('button').forEach(x => x.disabled = true);
        try { await apiPost('/api/feedback', { rating, question: lastQuestion, answer: text }, { timeout: 8000 }); } catch {}
        fb.textContent = 'Terima kasih atas maklum balas anda.';
      });
      fb.append(b);
    }
    bubble.append(fb);
  }
  row.append(bubble); msgs.append(row); scrollDown();
  return row;
}

function setChips(list = []) {
  chips.replaceChildren(...list.map(label => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.addEventListener('click', () => send(label));
    return b;
  }));
}

async function send(text) {
  if (busy || !text.trim()) return;
  const shown = text.trim();
  busy = true; input.disabled = true; sendBtn.disabled = true;
  addMsg(shown, 'user'); setChips([]);
  lastQuestion = shown;
  const typing = addMsg('', 'bot', { feedback: false });
  const bubble = typing.querySelector('.bubble');
  bubble.classList.add('typing');
  bubble.innerHTML = '<i></i><i></i><i></i>';
  try {
    const data = await apiPost('/api/chat', { message: shown }, { timeout: 15000 });
    typing.remove();
    addMsg(data.reply, 'bot');
    setChips(data.suggestions || []);
  } catch {
    typing.remove();
    addMsg('Maaf, pembantu tidak dapat dihubungi sekarang. Sila cuba lagi atau isi borang “Tanya pendaftaran”.');
    setChips(['Cara mendaftar', 'Waktu solat hari ini']);
  } finally {
    busy = false; input.disabled = false; sendBtn.disabled = false; input.focus();
  }
}

/* Panel dibuka dari kedudukan butang chat jika butang telah diseret (custom). */
function positionPanel() {
  const r = fab.getBoundingClientRect();
  const pw = Math.min(380, innerWidth - 16);
  const left = Math.min(innerWidth - pw - 8, Math.max(8, r.left + r.width / 2 - pw / 2));
  panel.style.left = `${left}px`;
  panel.style.right = 'auto';
  panel.style.transform = 'none';
  if (r.top + r.height < innerHeight / 2) {
    const top = r.bottom + 12;
    panel.style.top = `${top}px`;
    panel.style.bottom = 'auto';
    panel.style.height = `min(560px, calc(100dvh - ${top + 12}px))`;
  } else {
    const bottom = innerHeight - r.top + 12;
    panel.style.bottom = `${bottom}px`;
    panel.style.top = 'auto';
    panel.style.height = `min(560px, calc(100dvh - ${bottom + 12}px))`;
  }
  panel.classList.add('pop');
}

function openChat() {
  clearTimeout(closeTimer);
  panel.hidden = false; panel.classList.remove('closing');
  if (fab.dataset.custom) positionPanel();
  document.body.classList.add('chat-open');
  fab.setAttribute('aria-expanded', 'true');
  if (dot) dot.style.display = 'none';
  if (!welcomed) {
    welcomed = true;
    addMsg('Salam! 👋 Saya Pembantu Bestari. Tanya saya tentang cawangan, program, pendaftaran, event — atau waktu solat hari ini.', 'bot', { feedback: false });
    setChips(['Waktu solat hari ini', 'Senaraikan cawangan', 'Cara mendaftar', 'Event semasa']);
  }
  if (matchMedia('(pointer: fine)').matches) input.focus(); else panel.focus();
}

function closeChat() {
  if (panel.hidden) return;
  document.body.classList.remove('chat-open');
  fab.setAttribute('aria-expanded', 'false');
  const done = () => { panel.hidden = true; panel.classList.remove('closing', 'pop'); fab.focus(); };
  if (reduceMotion) return done();
  panel.classList.add('closing');
  closeTimer = setTimeout(done, 175);
}

if (fab && panel && form) {
  /* Tekan lama untuk seret butang chat ke mana-mana tepi skrin — kedudukan disimpan. */
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let dragState = null;
  let suppressClick = false;
  const placeFab = (side, pos) => {
    const fw = fab.offsetWidth || 168;
    const fh = fab.offsetHeight || 54;
    fab.dataset.custom = '1';
    fab.style.transform = 'none';
    if (side === 'left') {
      fab.style.left = '12px'; fab.style.top = `${clamp(pos - fh / 2, 8, Math.max(8, innerHeight - fh - 8))}px`;
    } else if (side === 'right') {
      fab.style.left = `${innerWidth - fw - 12}px`; fab.style.top = `${clamp(pos - fh / 2, 8, Math.max(8, innerHeight - fh - 8))}px`;
    } else if (side === 'top') {
      fab.style.left = `${clamp(pos - fw / 2, 8, Math.max(8, innerWidth - fw - 8))}px`; fab.style.top = '12px';
    } else {
      fab.style.left = `${clamp(pos - fw / 2, 8, Math.max(8, innerWidth - fw - 8))}px`; fab.style.top = `${innerHeight - fh - 12}px`;
    }
    fab.style.right = 'auto'; fab.style.bottom = 'auto';
  };
  const saveFab = (side, pos) => {
    try { localStorage.setItem('bestariChatDock', JSON.stringify({ side, pos })); } catch {}
  };
  try {
    const saved = JSON.parse(localStorage.getItem('bestariChatDock') || 'null');
    if (saved?.side) placeFab(saved.side, saved.pos || innerHeight / 2);
  } catch {}
  addEventListener('resize', () => {
    try {
      const saved = JSON.parse(localStorage.getItem('bestariChatDock') || 'null');
      if (saved?.side) placeFab(saved.side, saved.pos || innerHeight / 2);
    } catch {}
  });
  const onDragMove = e => {
    if (!dragState) return;
    const dx = e.clientX - dragState.x;
    const dy = e.clientY - dragState.y;
    if (!dragState.moved && Math.hypot(dx, dy) > 8) dragState.moved = true;
    if (!dragState.hold) return;
    fab.style.left = `${dragState.rect.left + dx}px`;
    fab.style.top = `${dragState.rect.top + dy}px`;
  };
  const endDrag = () => {
    removeEventListener('pointermove', onDragMove);
    removeEventListener('pointerup', endDrag);
    removeEventListener('pointercancel', endDrag);
    if (!dragState) return;
    const wasHold = dragState.hold;
    dragState = null;
    fab.classList.remove('dragging');
    if (!wasHold) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 350);
    const r = fab.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const [side] = [['bottom', innerHeight - cy], ['top', cy], ['left', cx], ['right', innerWidth - cx]]
      .sort((a, b) => a[1] - b[1])[0];
    const pos = side === 'left' || side === 'right' ? cy : cx;
    placeFab(side, pos);
    saveFab(side, pos);
  };
  fab.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const rect = fab.getBoundingClientRect();
    dragState = { x: e.clientX, y: e.clientY, moved: false, hold: false, rect };
    fab.dataset.custom = '1';
    fab.style.transform = 'none';
    fab.style.left = `${rect.left}px`;
    fab.style.top = `${rect.top}px`;
    fab.style.right = 'auto';
    fab.style.bottom = 'auto';
    addEventListener('pointermove', onDragMove);
    addEventListener('pointerup', endDrag);
    addEventListener('pointercancel', endDrag);
    setTimeout(() => {
      if (!dragState || dragState.moved) return;
      dragState.hold = true;
      fab.classList.add('dragging');
    }, 450);
  });
  fab.addEventListener('contextmenu', e => { if (dragState?.hold) e.preventDefault(); });
  fab.addEventListener('click', () => {
    if (suppressClick) { suppressClick = false; return; }
    panel.hidden ? openChat() : closeChat();
  });
  document.querySelector('#chat-close')?.addEventListener('click', closeChat);
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') closeChat(); });
  form.addEventListener('submit', e => { e.preventDefault(); send(input.value); input.value = ''; });
}
