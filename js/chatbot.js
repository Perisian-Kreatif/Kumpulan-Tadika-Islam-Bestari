// Chatbot Bestari — AI multimodal di Cloudflare Worker (NVIDIA). Tiada jawapan hardcoded tempatan.
import { CHAT_API_BASE, timeoutSignal } from './mcp-client.js';

const fab = document.querySelector('#chat-fab'), panel = document.querySelector('#chat-panel');
const msgs = document.querySelector('#chat-msgs'), chips = document.querySelector('#chat-chips');
const form = document.querySelector('#chat-form'), input = document.querySelector('#chat-input');
const sendBtn = document.querySelector('#chat-send'), dot = document.querySelector('#chat-dot');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let welcomed = false, busy = false, closeTimer = null;
const history = [];
let lastQuestion = '';
async function ask(text, image) {
  if (!CHAT_API_BASE) throw new Error('chatApiBase belum ditetapkan');
  const r = await fetch(`${CHAT_API_BASE}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: text, history: history.slice(-6), ...(image ? { image } : {}) }),
    signal: timeoutSignal(30000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.reply) throw new Error('AI tidak dapat dihubungi');
  return data;
}

// Render Markdown ringkas AI (bold/italic/code/link/tajuk) dengan selamat — escape HTML dahulu.
const formatChatText = text => text
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/^\|.*\|[ \t]*$/gm, line => /^\|[\s:|-]+\|$/.test(line) ? '' : line.replace(/^\||\|$/g, '').split('|').map(c => c.trim()).join(' · '))
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/^#{1,6}\s+(.*)$/gm, '<strong>$1</strong>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');

const scrollDown = () => msgs.scrollTo({ top: msgs.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' });
const addMsg = (text, who = 'bot', imageUrl = null) => {
  const row = document.createElement('div'); row.className = 'msg-row ' + who;
  if (who === 'bot') {
    const av = document.createElement('span'); av.className = 'avatar'; av.setAttribute('aria-hidden', 'true'); av.textContent = 'B';
    row.append(av);
  }
  const bubble = document.createElement('div'); bubble.className = 'bubble';
  if (imageUrl) {
    const im = document.createElement('img'); im.className = 'chat-img'; im.src = imageUrl; im.alt = 'Gambar yang dilampirkan';
    bubble.append(im);
  }
  if (who === 'bot' && text) bubble.innerHTML = formatChatText(text);
  else bubble.append(document.createTextNode(text));
  const time = document.createElement('div'); time.className = 'msg-time';
  time.textContent = new Date().toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit', hour12: true });
  bubble.append(time);
  if (who === 'bot' && text) {
    const fb = document.createElement('div'); fb.className = 'chat-feedback';
    for (const [rating, label] of [['up', '👍 Bagus'], ['down', '👎 Kurang']]) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
      b.addEventListener('click', async () => {
        fb.querySelectorAll('button').forEach(x => x.disabled = true);
        try {
          await fetch(`${CHAT_API_BASE}/api/feedback`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rating, question: lastQuestion, answer: text }),
            signal: timeoutSignal(8000),
          });
        } catch { /* maklum balas gagal dihantar — senyap */ }
        fb.textContent = 'Terima kasih atas maklum balas anda.';
      });
      fb.append(b);
    }
    bubble.append(fb);
  }
  row.append(bubble); msgs.append(row); scrollDown();
  return row;
};
const setChips = (list = []) => {
  chips.replaceChildren(...list.map(label => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.addEventListener('click', () => send(label)); return b;
  }));
};
async function send(text, image = null) {
  if (busy || (!text.trim() && !image)) return;
  const shown = text.trim() || 'Lihat gambar ini.';
  busy = true; input.disabled = true; sendBtn.disabled = true;
  addMsg(shown, 'user', image); setChips([]);
  lastQuestion = shown;
  history.push({ role: 'user', content: shown });
  const typing = addMsg('', 'bot');
  const bubble = typing.querySelector('.bubble');
  bubble.classList.add('typing'); bubble.innerHTML = '<i></i><i></i><i></i>';
  try {
    const data = await ask(shown, image);
    typing.remove();
    addMsg(data.reply, 'bot');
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
  const fileInput = document.querySelector('#chat-file');
  const preview = document.querySelector('#chat-preview');
  let pendingImage = null;
  document.querySelector('#chat-attach')?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', () => {
    const f = fileInput.files?.[0]; if (!f) return;
    if (!f.type.startsWith('image/') || f.size > 5_000_000) {
      addMsg('Maaf, gambar tidak sah atau melebihi 5 MB. Cuba gambar lain.', 'bot');
      fileInput.value = ''; return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      pendingImage = reader.result;
      if (preview) {
        preview.hidden = false;
        document.querySelector('#chat-preview-img').src = pendingImage;
        document.querySelector('#chat-preview-name').textContent = f.name;
      }
    };
    reader.readAsDataURL(f);
  });
  document.querySelector('#chat-remove-img')?.addEventListener('click', () => {
    pendingImage = null; if (fileInput) fileInput.value = ''; if (preview) preview.hidden = true;
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const img = pendingImage; pendingImage = null;
    if (preview) preview.hidden = true; if (fileInput) fileInput.value = '';
    send(input.value, img); input.value = '';
  });
}
