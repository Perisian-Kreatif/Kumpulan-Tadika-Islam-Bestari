# Worker Chatbot Bestari (Cloudflare + NVIDIA)

Worker ini menggantikan/menyokong chatbot peraturan tempatan dengan model AI
(build.nvidia.com, endpoint OpenAI-compatible). Kunci API disimpan sebagai
**rahsia Cloudflare** — tidak pernah dalam kod, repo atau `.env` projek.

## Deploy (sekali, dalam folder `worker/` ini)

```bash
npx wrangler login
npx wrangler secret put NVIDIA_API_KEY   # tampal kunci dari build.nvidia.com
npx wrangler deploy
```

Wrangler akan memaparkan URL `https://bestari-chatbot.<akaun>.workers.dev`.

## Sambungkan ke laman

Selepas deploy, tetapkan URL itu pada frontend (pilih satu):

- **Pantauan pelayar:** `localStorage.setItem('chatApiBase','https://bestari-chatbot.<akaun>.workers.dev')`
- **Kekal dalam kod:** beritahu saya URL tersebut — saya tetapkan sebagai lalai dalam `js/mcp-client.js` (`CHAT_API_BASE`)

Aliran chatbot kini: Worker Cloudflare (AI) → endpoint tempatan `server.py` (peraturan) → mesej ralat mesra. Konteks (cawangan/program/event/buletin/jawatan) diambil Worker daripada URL data dalam `wrangler.toml [vars]`.

## Ubah model / domain

- Model: `NVIDIA_MODEL` dalam `wrangler.toml` (kemudian `wrangler deploy` semula), contohnya model lain di build.nvidia.com.
- Asal dibenarkan (CORS): `ALLOWED_ORIGIN` — untuk production, tetapkan kepada domain laman sebenar anda sahaja.
- Had laju: aktifkan peraturan *Rate limiting* pada laluan `/api/chat` dalam dashboard Cloudflare (Security → WAF) supaya endpoint awam ini tidak disalahgunakan / membakar kuota API.

## Pembangunan lokal

Salin `.dev.vars.example` ke `.dev.vars`, isi kunci ujian anda di dalamnya
(fail itu diabaikan git), kemudian:

```bash
npx wrangler dev
```
