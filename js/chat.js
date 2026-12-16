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

function openChat() {
  clearTimeout(closeTimer);
  panel.hidden = false; panel.classList.remove('closing');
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
  const done = () => { panel.hidden = true; panel.classList.remove('closing'); fab.focus(); };
  if (reduceMotion) return done();
  panel.classList.add('closing');
  closeTimer = setTimeout(done, 175);
}

if (fab && panel && form) {
  fab.addEventListener('click', () => panel.hidden ? openChat() : closeChat());
  document.querySelector('#chat-close')?.addEventListener('click', closeChat);
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') closeChat(); });
  form.addEventListener('submit', e => { e.preventDefault(); send(input.value); input.value = ''; });
}
