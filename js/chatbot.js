// Chatbot Bestari — endpoint tempatan /api/chat (tanpa API luar).
import { MCP_BASE } from './mcp-client.js';

const fab = document.querySelector('#chat-fab'), panel = document.querySelector('#chat-panel');
const msgs = document.querySelector('#chat-msgs'), chips = document.querySelector('#chat-chips');
const form = document.querySelector('#chat-form'), input = document.querySelector('#chat-input');
const dot = document.querySelector('#chat-dot');
let welcomed = false;

const addMsg = (text, who = 'bot') => {
  const row = document.createElement('div'); row.className = 'msg-row ' + who;
  const bubble = document.createElement('div'); bubble.className = 'bubble'; bubble.textContent = text;
  row.append(bubble); msgs.append(row); msgs.scrollTop = msgs.scrollHeight;
  return row;
};
const setChips = (list = []) => {
  chips.replaceChildren(...list.map(label => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.addEventListener('click', () => send(label)); return b;
  }));
};
async function send(text) {
  if (!text.trim()) return;
  addMsg(text, 'user'); setChips([]);
  const typing = addMsg('', 'bot');
  typing.firstChild.classList.add('typing');
  typing.firstChild.innerHTML = '<i></i><i></i><i></i>';
  try {
    const r = await fetch(`${MCP_BASE}/api/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text }), signal: AbortSignal.timeout(5000),
    });
    const data = await r.json();
    typing.remove();
    addMsg(data.reply || 'Maaf, saya tidak dapat menjawab sekarang.');
    setChips(data.suggestions || []);
  } catch {
    typing.remove();
    addMsg('Maaf, pembantu tidak dapat dihubungi sekarang. Sila cuba lagi atau isi borang “Tanya pendaftaran” di atas.');
    setChips(['Cara mendaftar', 'Senaraikan cawangan']);
  }
}
function openChat() {
  panel.hidden = false; fab.setAttribute('aria-expanded', 'true');
  if (dot) dot.style.display = 'none';
  if (!welcomed) {
    welcomed = true;
    addMsg('Assalamualaikum! Saya pembantu Bestari. Tanya saya tentang cawangan, program, event semasa, buletin, jawatan kosong atau cara mendaftar.');
    setChips(['Senaraikan cawangan', 'Event semasa', 'Jawatan kosong', 'Cara mendaftar']);
  }
  input.focus();
}
function closeChat() {
  panel.hidden = true; fab.setAttribute('aria-expanded', 'false'); fab.focus();
}
fab.addEventListener('click', () => panel.hidden ? openChat() : closeChat());
document.querySelector('#chat-close').addEventListener('click', closeChat);
panel.addEventListener('keydown', e => { if (e.key === 'Escape') closeChat(); });
form.addEventListener('submit', e => { e.preventDefault(); send(input.value); input.value = ''; input.focus(); });
