# Tadika dan Taska Islam Bestari

Laman modular vanilla HTML/CSS/JS + sistem akaun + panel admin, dibina untuk
**kos sifar**: pelayan Python stdlib + SQLite semasa membangun, Cloudflare
Workers + D1 semasa production, chatbot berasaskan peraturan (tiada API AI
berbayar), dan Google Sheets hanya sebagai **cermin laporan** (pilihan).

Kedua-dua backend (lokal dan production) menggunakan **kontrak API yang sama**,
jadi frontend, ujian dan aliran kerja tidak berubah antara persekitaran.

## Halaman

| Awam | Akaun | Admin |
|---|---|---|
| `index.html` (utama) | `log-masuk.html` | `admin.html` (tab Ringkasan / Akaun / Kandungan / Laporan) |
| `tentang.html` · `cawangan.html` | `daftar.html` (daftar + terima jemputan) | |
| `program.html` · `kemasukan.html` | `akaun.html` (profil, password, hebahan ikut peranan) | |
| `papan.html` · `kerjaya.html` | | |
| `ulasan.html` · `soalan.html` · `hubungi.html` | | |

Shell dikongsi disuntik pelayan daripada `partials/header.html`,
`partials/footer.html` dan `partials/chat.html`. Halaman mesti dilayan melalui
pelayan (bukan dibuka sebagai fail terus). `dev-system.html` kini hanya
mengalihkan ke `admin.html`.

## Jalankan (lokal)

```bash
./start.sh                 # http://localhost:6765 (port lalai)
./start.sh 8080            # port lain
./stop.sh
```

Windows: `start-mcp.bat`.

Cipta akaun pentadbir pertama (sekali sahaja):

```bash
python3 tools/create_admin.py --email admin@example.com --name "Pentadbir"
```

Panel admin: <http://localhost:6765/admin.html>. Boleh log masuk dengan:
akaun peranan `admin`, password bootstrap `BESTARI_ADMIN_PASSWORD` (dari `.env`),
atau akaun Google yang telah diluluskan sebagai admin.

Salin `.env.example` ke `.env` dan isi nilai. **Jangan commit `.env`.**

## Aliran akaun (satu kontrak, dua backend)

```text
Daftar sendiri            Admin cipta              Jemputan (7 hari)
nama+emel+password        nama+emel+peranan+pass   admin jana pautan
        |                        |                        |
   status MENUNGGU          status AKTIF            status JEMPUTAN
        |                        |                        |
 admin lulus/tolak              |                 pengguna buka pautan
   /          \                 |                 tetapkan password
AKTIF        DITOLAK            |                        |
  |             |               |                     AKTIF
log masuk    disekat            |                     log masuk
                              log masuk
```

Peraturan utama:

- Pengguna **tidak boleh** memilih peranan `admin` semasa daftar sendiri.
- Log masuk hanya dibenarkan untuk akaun `aktif` + `is_active=1`.
- Setiap kelulusan, penolakan, jemputan, reset password dan tindakan admin
  direkodkan dalam `audit_log`.
- Sesi ialah token rawak 7 hari; pelayan menyimpan hanya hash token.
- Password disimpan sebagai PBKDF2-SHA256 (100,000 iterasi) + salt rawak.
- `public_user()` tidak pernah mendedahkan hash, salt, `google_sub` atau token.

Google Sign-In adalah pilihan. Emel dalam `GOOGLE_TRUSTED_DOMAINS` boleh terus
aktif; emel lain berstatus `menunggu` sehingga diluluskan admin.

## Struktur fail

| Fail | Fungsi |
|---|---|
| `server.py` | HTTP nipis: routing, suntikan partials, header keselamatan, MCP |
| `auth_api.py` | API akaun: daftar, jemputan, log masuk, Google, profil, admin users |
| `admin_api.py` | Status panel, kelulusan ulasan, CRUD kandungan, laporan |
| `db.py` | Skema SQLite + migrasi ringan + helper selamat |
| `chat.py` | Chat peraturan (percuma) + soalan dinamik dari DB |
| `grade.py` | Gred kesihatan laman automatik |
| `gas.py` | Hantar cermin laporan ke GAS/Sheets (pilihan, satu arah) |
| `js/config.js` `api.js` `auth.js` `ui.js` | Teras frontend: URL, fetch, sesi, komponen |
| `js/main.js` | Pintu masuk: shell → monitor → akaun → modul halaman |
| `js/home.js` `site.js` `chat.js` `profile.js` `bulletin.js` | Modul setiap halaman |
| `js/log-masuk.js` `daftar.js` `akaun.js` | Aliran akaun |
| `js/admin.js` | Panel admin (tab + tindakan) |
| `worker/src/index.js` | Backend production: kontrak API yang sama di Cloudflare |
| `data/branches.json` | Sumber kandungan awal, disemai ke DB/D1 |
| `tools/create_admin.py` | Cipta akaun pentadbir pertama |

Peraturan modular: satu fail untuk satu fungsi; pecahkan hanya apabila fail
melebihi ~250 baris atau fungsi sama diperlukan oleh dua halaman.

## API utama

```text
GET  /api/health /api/stats /api/content /api/branches /api/grade
GET  /api/reviews /api/events /api/bulletins /api/jobs /api/random
POST /api/enquiry /api/review /api/chat /api/feedback /api/track /api/log

POST /api/auth/register /api/auth/accept-invite /api/auth/login
POST /api/auth/google /api/auth/logout /api/auth/profile
POST /api/auth/change-password
GET  /api/auth/me

POST /api/admin/login
GET  /api/admin/status /api/admin/users /api/admin/audit /api/admin/devinfo
POST /api/admin/users /api/admin/users/invite /api/admin/users/approve
POST /api/admin/users/reject /api/admin/users/status /api/admin/users/reset
POST /api/admin/review /api/admin/enquiry /api/admin/qa
POST /api/admin/event /api/admin/bulletin /api/admin/job /api/admin/program
POST /api/admin/dev-report /api/admin/delete
```

Auth pengguna: `Authorization: Bearer <token>`.
Auth admin bootstrap: `X-Admin-Token: <BESTARI_ADMIN_PASSWORD>`.
Kedua-dua backend memulangkan bentuk respons yang sama.

## Kos sifar

| Komponen | Pilihan percuma |
|---|---|
| Laman | GitHub Pages |
| API production | Cloudflare Workers (kuota percuma) |
| DB production | Cloudflare D1 (kuota percuma) |
| DB lokal | SQLite (stdlib Python) |
| Chat | Peraturan + data D1/JSON — tiada API AI berbayar |
| Laporan | GAS + Google Sheets (pilihan, satu arah) |
| E-mel | Tiada penghantaran automatik; pautan jemputan disalin/dihantar manual |

Tiada `NVIDIA_API_KEY`, `GITHUB_TOKEN` atau langganan AI diperlukan.
Jika kunci lama pernah dimasukkan ke `.env` atau Worker secret, **batalkan
(revoke)** kunci tersebut di pentadbir penyedia masing-masing.

## Production (Cloudflare)

Lihat `worker/README.md`. Ringkasnya:

```bash
cd worker
npx wrangler login
npx wrangler secret put ADMIN_PASSWORD
npx wrangler d1 migrations apply bestari-traffic   # jika menggunakan migrasi
npx wrangler deploy
```

Tetapkan `ALLOWED_ORIGIN` kepada domain laman sebenar dalam `wrangler.toml`.
Skema D1 dicipta secara automatik pada permintaan pertama (`ensureSchema`).

## GAS / Google Sheets (pilihan)

`gas/MonitorFeedback.gs` ialah satu-satunya skrip cermin. Ia menerima salinan
laporan (pendaftaran, ulasan, soalan, event, buletin, jawatan, pengguna, laporan
dev, lawatan/chat) daripada backend lokal atau Worker. **Tiada tarik data dari
Sheets** — sumber kebenaran ialah SQLite/D1. Kata laluan, hash, token dan rahsia
tidak pernah dihantar ke Sheets.

Pemasangan penuh diterangkan di bahagian atas fail tersebut. Ringkasnya: cipta
Sheet → Extensions > Apps Script → tampal skrip → tetapkan Script property
`GAS_SECRET` → deploy Web App → isi `BESTARI_GAS_URL` + `BESTARI_GAS_SECRET`
(lokal) atau `MONITOR_GAS_URL` + `MONITOR_GAS_SECRET` (Worker).

## Ujian

```bash
python3 tools/test_e2e.py --target local
python3 tools/test_e2e.py --target local --create-test-user
python3 tools/test_e2e.py --target both --report tools/e2e-report.json
```

Ujian merangkumi tetamu, chat, tracking, auth negatif, aliran daftar→lulus→
log masuk, kandungan admin, keselamatan fail dan UAC. Rekod ujian ditanda
`TEST-E2E` dan dibersihkan semula.

## Git

`.env`, `bestari.db`, `server.log` dan `.server.pid` dikecualikan melalui
`.gitignore`. Tolak ke remote dengan `push.bat "mesej"` atau
`node push.js "mesej"` selepas `git remote add origin <URL>`.

Dokumen lanjut: `docs/ARKITEKTUR-AKAUN.md` (akaun & keselamatan) ·
`docs/PETA-WORKFLOW-ASCII.md` (peta aliran penuh) · `worker/README.md`.
