# Tadika dan Taska Islam Bestari

Laman modular vanilla HTML/CSS/JS (Bahasa Melayu utama) + pelayan Python stdlib
dengan database SQLite, chatbot tempatan, panel pantau/debug dan penyegerakan
ke Google Apps Script (GAS) + Google Sheets.

Satu HTML bagi setiap menu (tiada pautan `#` dalam navigasi): `index.html`
(utama + Hari Ini) · `tentang.html` (timeline sejarah) · `cawangan.html` ·
`program.html` · `kemasukan.html` · `papan.html` (event + buletin ibu
bapa/guru) · `kerjaya.html` · `ulasan.html` · `soalan.html` (FAQ + schema
FAQPage) · `hubungi.html`. Shell dikongsi disuntik pelayan daripada
`partials/header.html`, `partials/footer.html` dan `partials/chat.html`
— halaman mesti dilayan melalui pelayan (bukan dibuka sebagai fail terus).

## Jalankan

- Linux/macOS: `./start.sh` (port lalai 6765, atau `./start.sh 8080`) · `./stop.sh`
- Windows: `start-mcp.bat`
- Laman: http://localhost:6765 · MCP: http://localhost:6765/mcp
- Panel Pantau & Debug: http://localhost:6765/admin.html

## Password admin (panel `/admin.html`)

Ditetapkan dalam fail `.env` (rahsia, tidak dikomit ke git):

```
BESTARI_ADMIN_PASSWORD=tukar-kunci-anda-di-sini
```

Salin dari `.env.example`, tukar nilai, kemudian restart pelayan.
Panel hanya boleh dibuka melalui URL `/admin.html` dan memerlukan password ini.

## Struktur (modul pendek, jangan bina satu fail raksasa)

| Fail | Fungsi |
|---|---|
| `index.html` + halaman setiap menu, `admin.html` | Laman utama, 9 halaman menu & panel pantau (gate password) |
| `css/tokens|base|components|chat|admin.css` | Token (termasuk motion Astryx), gaya, chatbot, panel |
| `js/app.js`, `render.js`, `db.js`, `mcp-client.js`, `chatbot.js`, `admin.js` | Frontend modular |
| `server.py` | HTTP nipis: route + MCP + header keselamatan |
| `db.py` | SQLite: cawangan, program, pendaftaran, ulasan, chat, visits, event, buletin, jawatan, soalan dynamic |
| `chat.py` | Chatbot tanpa API luar (peraturan + soalan dynamic DB) |
| `gas.py` | Sync dua hala ke GAS/Sheets |
| `grade.py` | Gred website automatik (monitor) |
| `admin_api.py` | Status/debug, kelulusan ulasan, CRUD kandungan, tarik Sheets |
| `gas/Code.gs` | Template GAS untuk dideploy bawah akaun sekolah (lihat pautan di bawah) |
| `data/branches.json` | Sumber kandungan awal, disemai ke DB |

Token reka bentuk diselaraskan dengan panduan **Astryx MCP** (tersambung dalam
`opencode.json`): token semantik, motion fast 175ms / medium 410ms, elevation
untuk FAB/panel, fokus kembali & hormat `prefers-reduced-motion`. Laman kekal
vanilla — prinsip Astryx dipakai, bukan keseluruhan React.

## Database & GAS/Sheets

1. SQLite (`bestari.db`, automatik) ialah cache/relay tempatan: pendaftaran,
   ulasan, log chat, pengunjung, event, buletin, jawatan, soalan dynamic.
2. Production disegerakkan ke GAS + Google Sheets — ikut `gas/Code.gs`:
   cipta Sheet, tampal kod, tetapkan script property `GAS_SECRET`, deploy
   Web App (Execute as: Me, Access: Anyone), kemudian isi dalam `.env`:
   `BESTARI_GAS_URL` dan `BESTARI_GAS_SECRET`, restart pelayan.
3. Tab Sheets: `Pendaftaran`, `Ulasan`, `Soalan Baharu`, `Soalan` (dynamic),
   `Event`, `Buletin`, `Jawatan Kosong`, `Maklum Balas UI`.
   Butang di panel admin menarik semula Soalan/Event/Buletin/Jawatan dari Sheets.

## Static Repo API (event)

Event terkini boleh dimuatkan daripada repo API statik (`static-api/events.json`)
sebagai alternatif/fallback kepada database:

1. Tetapkan `localStorage.setItem('staticApiBase','https://<user>.github.io/<repo>')`
   untuk mengutamakan repo statik berasingan, atau
2. Biarkan kosong — frontend guna `/api/events` (DB) dahulu, kemudian
   `/static-api/events.json` repo ini sendiri sebagai sandaran.

Jana semula fail statik daripada DB dengan `python3 tools/export_static.py`,
kemudian komit & tolak `static-api/*.json`. Format diterangkan dalam
`static-api/README.md`.

## API utama

- `GET /api/health /api/stats /api/content /api/branches /api/grade`
- `GET /api/reviews /api/events /api/bulletins /api/jobs /api/random`
- `POST /api/enquiry /api/review /api/chat /api/visit /api/log`
- `POST /api/admin/login` + `/api/admin/*` (header `X-Admin-Token: <password .env>`)
- MCP `POST /mcp`: `random_quote`, `random_activity`, `list_branches`,
  `ask_bestari`, `site_grade`

## Git

Repo lokal diinisialisasi dalam folder ini. `.env`, `bestari.db`, `server.log`
dan `.server.pid` dikecualikan melalui `.gitignore`. Tolak ke remote dengan
`push.bat "mesej"` atau `node push.js "mesej"` selepas `git remote add origin <URL>`.
