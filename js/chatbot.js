// Chatbot Bestari — endpoint tempatan /api/chat (tanpa API luar).
import { MCP_BASE, CHAT_API_BASE, timeoutSignal } from './mcp-client.js';

const fab = document.querySelector('#chat-fab'), panel = document.querySelector('#chat-panel');
const msgs = document.querySelector('#chat-msgs'), chips = document.querySelector('#chat-chips');
const form = document.querySelector('#chat-form'), input = document.querySelector('#chat-input');
const sendBtn = document.querySelector('#chat-send'), dot = document.querySelector('#chat-dot');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let welcomed = false, busy = false, closeTimer = null;
const history = [];
async function ask(text) {
  const bases = [...new Set([CHAT_API_BASE, MCP_BASE].filter(Boolean))]; // Worker AI dahulu, tempatan sandaran
  for (const base of bases) {
    try {
      const r = await fetch(`${base}/api/chat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history: history.slice(-6) }),
        signal: timeoutSignal(15000),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.reply) return data;
    } catch { /* cuba asas seterusnya */ }
  }
  throw new Error('chat tidak dapat dihubungi');
}

const scrollDown = () => msgs.scrollTo({ top: msgs.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' });
const addMsg = (text, who = 'bot') => {
  const row = document.createElement('div'); row.className = 'msg-row ' + who;
  if (who === 'bot') {
    const av = document.createElement('span'); av.className = 'avatar'; av.setAttribute('aria-hidden', 'true'); av.textContent = 'B';
    row.append(av);
  }
  const bubble = document.createElement('div'); bubble.className = 'bubble'; bubble.textContent = text;
  row.append(bubble); msgs.append(row); scrollDown();
  return row;
};
const setChips = (list = []) => {
  chips.replaceChildren(...list.map(label => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.addEventListener('click', () => send(label)); return b;
  }));
};
async function send(text) {
  if (!text.trim() || busy) return;
  busy = true; input.disabled = true; sendBtn.disabled = true;
  addMsg(text, 'user'); setChips([]);
  history.push({ role: 'user', content: text });
  const typing = addMsg('', 'bot');
  const bubble = typing.querySelector('.bubble');
  bubble.classList.add('typing'); bubble.innerHTML = '<i></i><i></i><i></i>';
  try {
    const data = await ask(text);
    typing.remove();
    addMsg(data.reply);
    history.push({ role: 'assistant', content: data.reply });
    setChips(data.suggestions || []);
  } catch {
    typing.remove();
    addMsg('Maaf, pembantu tidak dapat dihubungi sekarang. Sila cuba lagi atau isi borang “Tanya pendaftaran” di atas.');
    setChips(['Cara mendaftar', 'Senaraikan cawangan']);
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
    addMsg('Assalamualaikum! Saya pembantu Bestari. Tanya saya tentang cawangan, program, event semasa, buletin, jawatan kosong atau cara mendaftar.');
    setChips(['Senaraikan cawangan', 'Event semasa', 'Jawatan kosong', 'Cara mendaftar']);
  }
  // Fokus input hanya pada tetikus; pada sentuh kekalkan panel supaya papan kekunci tak melompat
  if (matchMedia('(pointer: fine)').matches) input.focus(); else panel.focus();
}
function closeChat() {
  if (panel.hidden) return;
  document.body.classList.remove('chat-open');
  fab.setAttribute('aria-expanded', 'false');
  const done = () => { panel.hidden = true; panel.classList.remove('closing'); fab.focus(); };
  if (reduceMotion) return done();
  panel.classList.add('closing');
  closeTimer = setTimeout(done, 175); // selaras --dur-fast / --ease-exit
}
if (fab && panel && form) {
  fab.addEventListener('click', () => panel.hidden ? openChat() : closeChat());
  document.querySelector('#chat-close')?.addEventListener('click', closeChat);
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') closeChat(); });
  form.addEventListener('submit', e => { e.preventDefault(); send(input.value); input.value = ''; });
}
