# Peta Workflow Sistem Bestari — Lukisan ASCII

> Sumber semakan: `server.py`, `auth_api.py`, `admin_api.py`, `db.py`,
> `chat.py`, `gas.py`, `grade.py`, `worker/src/index.js`, `js/*`,
> `README.md`, `docs/ARKITEKTUR-AKAUN.md`.
> Tarikh semakan: 2026-12-16.

---

## 0. Gambar besar

```text
                         PELAWAT / PENGGUNA
                                |
                 +--------------+--------------+
                 |                             |
        Laman statik HTML/CSS/JS        Panel admin (admin.html)
        (satu modul setiap halaman)     (tab + borang + jadual)
                 |                             |
                 +--------------+--------------+
                                |
                     sat kontrak API yang sama
                                |
              +-----------------+-----------------+
              |                                   |
   LOKAL (membangun)                    PRODUCTION (pengguna)
   server.py + SQLite                   Cloudflare Worker + D1
   - partials disuntik pelayan          - fail statik di GitHub Pages
   - MCP /mcp untuk alat pembangun      - API di workers.dev
   - chat peraturan (chat.py)           - chat peraturan (JS)
              |                                   |
              +-----------------+-----------------+
                                |
                   GAS/Sheets (pilihan, SATU ARAH)
                   cermin laporan untuk pemilik sekolah
```

Prinsip:

1. **Satu kontrak API** — frontend dan ujian sama untuk lokal & production.
2. **SQLite/D1 ialah sumber kebenaran** — Sheets hanya salinan laporan.
3. **Tiada API AI berbayar** — chat menggunakan peraturan + data DB/JSON.
4. **Satu halaman, satu modul JS** — mudah dibaca dan dibaiki.
5. **Semua tindakan sensitif direkod** dalam `audit_log`.

---

## 1. Muat laman (partials & modul)

```text
GET /index.html
   |
   v
server.py cari fail -> ganti token:
   <!--HEADER-->  -> partials/header.html
   <!--FOOTER-->  -> partials/footer.html
   <!--CHAT-->    -> partials/chat.html
   |
   v
Pelayar muat:
   js/theme-init.js   (tema awal, elak kelip)
   js/main.js         (module)
        |
        +-- layout.js      pulihkan partials jika hos statik
        +-- ui.js          initShell(): tema, nav, jam, reveal
        +-- monitor.js     trackVisit() + log ralat
        +-- bulletin.js    rotator buletin
        +-- auth.js        fetchMe() -> refreshNav()
        +-- page module    ikut <body data-page="...">
```

Peta `data-page`:

| `data-page` | Fail modul | Halaman |
|---|---|---|
| `home` | `js/home.js` | `index.html` |
| `site` | `js/site.js` | tentang, cawangan, program, kemasukan, papan, kerjaya, ulasan, soalan, hubungi |
| `log-masuk` | `js/log-masuk.js` | `log-masuk.html` |
| `daftar` | `js/daftar.js` | `daftar.html` |
| `akaun` | `js/akaun.js` | `akaun.html` |
| `admin` | `js/admin.js` | `admin.html` |

Chat hanya dimuat jika elemen `#chat-fab` wujud.

---

## 2. Akaun — daftar, kelulusan, jemputan

```text
DAFTAR SENDIRI
  daftar.html
     |  POST /api/auth/register {name,email,password,role}
     v
  users(status=menunggu, source=daftar)
     |  audit: register
     |  GAS: pengguna (nama/emel/peranan/status sahaja)
     v
  "Pendaftaran diterima — tunggu kelulusan admin"
     |
     |  admin buka admin.html > Akaun
     v
  approve -> users(status=aktif, role=peranan akhir, approved_by/at)
  reject  -> users(status=ditolak, reject_reason), sesi dipadam
     |
     v
  log masuk -> POST /api/auth/login
     |
     +-- status menunggu -> 401 "menunggu kelulusan admin"
     +-- status ditolak  -> 401 "akaun ditolak"
     +-- is_active=0     -> 401 "akaun tidak aktif"
     +-- aktif           -> token sesi 7 hari + user
```

```text
JEMPUTAN (7 hari)
  admin isi nama/emel/peranan (guru|ibu_bapa)
     |  POST /api/admin/users/invite
     v
  users(status=jemputan) + invite_tokens(hash token, tamat)
     |  respons: /daftar.html?invite=<token>
     v
  pengguna buka pautan -> POST /api/auth/accept-invite {token,password,name?}
     |
     +-- token salah/tamat -> 400
     +-- token sah -> users(status=aktif), token dimakan
     v
  token sesi + user (terus log masuk)
```

```text
GOOGLE SIGN-IN
  butang Google -> credential
     |  POST /api/auth/google
     v
  sahkan tokeninfo: aud, email_verified, iss
     |
     +-- google_sub dijumpai -> semak status
     +-- emel dijumpai       -> pautkan google_sub
     +-- tiada               -> cipta users(source=google)
                                  domain dipercayai -> aktif
                                  selain itu        -> menunggu
     v
  aktif -> token sesi; menunggu -> mesej kelulusan
```

```text
SESI
  Authorization: Bearer <token>
     |  pelayan hash token -> sessions(token_hash,user_id,expires_at)
     v
  sesi sah + user aktif -> dibenarkan
  logout -> DELETE sessions
  tukar password -> sesi lain dipadam, sesi semasa kekal
```

---

## 3. Profil & halaman akaun

```text
akaun.html (perlu log masuk)
   |
   +-- GET  /api/auth/me              -> kad profil + peranan
   +-- POST /api/auth/profile         -> nama, telefon, avatar (maks 400KB)
   +-- POST /api/auth/change-password -> password semasa disemak
   +-- hebahan ikut peranan:
         guru      -> buletin audience=guru + umum
         ibu_bapa  -> buletin audience=ibu_bapa + umum
         admin     -> pautan ke admin.html
```

---

## 4. Borang awam — pertanyaan & ulasan

```text
hubungi.html / kemasukan.html
   |  POST /api/enquiry
   v
enquiries(status=baru) -> GAS cermin -> admin tab Ringkasan
   |
   admin tanda "dihubungi" -> POST /api/admin/enquiry {id,status}
   v
enquiries(status=dihubungi)

ulasan.html
   |  POST /api/review
   v
reviews(status=pending) -> GAS cermin
   |
   admin tab Ringkasan -> Luluskan / Tolak
   v
GET /api/reviews hanya memulangkan status=approved
```

---

## 5. Chat peraturan (kos sifar)

```text
Pelawat taip mesej
   |  POST /api/chat {message}
   v
had laju 10/min/IP
   |
   v
cocokkan (susunan):
   1. salam / terima kasih
   2. nama/alamat cawangan
   3. Pratahfiz / aktiviti / kata semangat
   4. pendaftaran / yuran / syarat
   5. Taska / Tadika / umur
   6. event / jawatan / buletin
   7. telefon / hubungi
   8. senarai cawangan
   9. nama program
  10. soalan dinamik (qa_dynamic) daripada admin
  11. fallback -> beri contoh soalan
   |
   v
{reply, intent, suggestions}
   |
   +-- chat_logs (message, reply, intent)
   +-- fallback -> GAS "soalan_baru"
```

Tiada panggilan ke NVIDIA/OpenAI. Data konteks diambil dari DB/JSON.

---

## 6. Panel admin

```text
admin.html
   |
   log masuk (pilih satu):
   +-- akaun admin (emel+password) -> Bearer token
   +-- Google (akaun admin)        -> Bearer token
   +-- password bootstrap          -> X-Admin-Token
   |
   v
Tab Ringkasan
   +-- isu perlu tindakan (akaun menunggu, pertanyaan baru, ulasan, ralat)
   +-- metrik: akaun, pengunjung, pertanyaan, ulasan, chat, kandungan
   +-- ulasan menunggu + pertanyaan terkini
   +-- gred laman (SEO/keselamatan/aksesibiliti/prestasi/fungsi)

Tab Akaun
   +-- senarai menunggu -> Luluskan / Tolak
   +-- jemput akaun (pautan 7 hari)
   +-- cipta akaun aktif
   +-- semua akaun -> aktif/nyahaktif / reset password
   +-- jejak audit terkini

Tab Kandungan
   +-- tambah event / buletin (pratonton) / jawatan / program / QA
   +-- senarai kandungan semasa + padam

Tab Laporan
   +-- hantar laporan pembangun
   +-- ralat pelayar, soalan chatbot, laporan terkini
```

Semua panggilan admin menggunakan `auth: true, admin: true` melalui `js/api.js`.
Jika respons 401, sesi dibersihkan dan borang log masuk dipaparkan semula.

---

## 7. Kandungan awam

```text
GET /api/content   -> branches + programs + quotes + activities
GET /api/events    -> event akan datang (date >= hari ini)
GET /api/bulletins -> pinned dahulu; ?audience=guru|ibu_bapa|umum
GET /api/jobs      -> active=1 dan belum tutup
GET /api/reviews   -> hanya approved
GET /api/random    -> quote / activity rawak
```

Sumber:

1. SQLite/D1 (utama).
2. JSON statik `data/branches.json` dan `static-api/*.json` (sandaran production
   apabila D1 kosong).

Admin menambah kandungan melalui tab Kandungan. Setiap tambahan dihantar ke
GAS sebagai cermin laporan (jika dikonfigurasi) dan boleh dipadam melalui
`POST /api/admin/delete`.

---

## 8. Penjejakan pelawat & statistik

```text
js/monitor.js trackVisit()
   |  POST /api/track {path, visitor_id}
   v
tolak bot (UA/bot score) -> tiada rekod
   |
   v
visits(path, visitor_id, ip_hash, country, city)
   |  ip_hash = SHA-256(ip|hari) — tidak menyimpan IP mentah
   v
GET /api/stats
   -> visitors_today / visitors_total (unik)
   -> pageviews_today / pageviews_total
```

---

## 9. GAS / Google Sheets — cermin satu arah

```text
Backend (SQLite/D1)
   |
   |  gas_push(kind, payload) / gasReport(...)
   v
GAS Web App -> Google Sheets
   tab: Pendaftaran, Ulasan, Soalan Baharu, Maklum Balas UI,
        Event, Buletin, Jawatan, Pengguna, Laporan Dev

TIDAK ADA aliran Sheets -> DB.
Jika GAS gagal, sistem tetap berjalan (hantar secara latar/gagal senyap).
Rahsia tidak pernah dihantar: password, hash, salt, token, google_sub.
```

Konfigurasi (pilihan):

```env
BESTARI_GAS_URL=https://script.google.com/macros/s/XXXX/exec
BESTARI_GAS_SECRET=...
```

Production Worker: `wrangler secret put MONITOR_GAS_URL` dan
`MONITOR_GAS_SECRET`.

---

## 10. Keselamatan

| Kawalan | Lokal | Production |
|---|---|---|
| Hash password | PBKDF2-SHA256 100k | PBKDF2-SHA256 100k |
| Sesi | token rawak, hash dalam DB | sama |
| Had log masuk | 5 gagal / 5 min / IP | sama (per-isolate) |
| Had chat | 10 / min / IP | sama (per-isolate) |
| Fail sensitif | `.env`, `*.py`, `*.db`, `*.log` disekat | tidak berada dalam repo |
| Header | CSP, X-Frame-Options, nosniff, Referrer-Policy | sama |
| CORS | kosong = origin sama | `ALLOWED_ORIGIN` sahaja |
| Audit | `audit_log` | `audit_log` |
| Data awam | `public_user()` tanpa rahsia | sama |

---

## 11. Perbandingan lokal vs production

| Perkara | Lokal | Production |
|---|---|---|
| Hos laman | `server.py:6765` | GitHub Pages |
| Backend | Python stdlib | Cloudflare Worker |
| DB | SQLite `bestari.db` | Cloudflare D1 |
| Partials | disuntik pelayan | `js/layout.js` |
| Chat | `chat.py` (peraturan) | JS (peraturan) |
| Akaun | `auth_api.py` | `worker/src/index.js` |
| Admin | `auth_api.py` + `admin_api.py` | `worker/src/index.js` |
| MCP `/mcp` | ada (alat pembangun) | tiada |
| GAS | hantar sahaja | hantar sahaja |

Kontrak API, bentuk respons dan aliran kerja adalah sama.

---

## 12. Sumber kebenaran data

| Data | Sumber | Disunting di | Cermin |
|---|---|---|---|
| Cawangan/program asas | `data/branches.json` -> DB/D1 | admin (program) | GAS |
| Akaun & peranan | `users` | admin / daftar / Google | GAS (tanpa rahsia) |
| Sesi & jemputan | `sessions`, `invite_tokens` | sistem | tidak |
| Audit | `audit_log` | sistem | tidak |
| Pendaftaran murid | `enquiries` | borang awam + admin | GAS |
| Ulasan | `reviews` | borang awam + admin | GAS |
| Event/buletin/jawatan | DB/D1 | admin | GAS |
| Soalan chatbot | `qa_dynamic` | admin | GAS |
| Log chat/feedback | `chat_logs`, `feedback` | sistem | GAS |
| Ralat pelayar | `error_logs` | sistem | tidak |
| Laporan pembangun | `dev_reports` | admin | GAS |
| Lawatan | `visits` | sistem | tidak |
| Rahsia | `.env` / Worker secret | manusia | **tidak pernah** |

---

## 13. Peta fail

```text
backend lokal                      frontend
  server.py                          index.html + 9 halaman awam
  auth_api.py                        log-masuk.html daftar.html akaun.html
  admin_api.py                       admin.html
  db.py                              js/config.js  api.js  auth.js  ui.js
  chat.py                            js/main.js  layout.js  monitor.js
  gas.py                             js/home.js  site.js  chat.js
  grade.py                           js/profile.js bulletin.js
  data/branches.json                 js/log-masuk.js daftar.js akaun.js
                                     js/admin.js
worker/
  src/index.js  (kontrak sama)
  wrangler.toml
  .dev.vars.example

dokumen: README.md docs/ARKITEKTUR-AKAUN.md docs/PETA-WORKFLOW-ASCII.md
ujian  : tools/test_e2e.py tools/create_admin.py
```

---

## 14. Semakan pantas selepas perubahan

```bash
# 1. Sintaks
python3 -m py_compile server.py db.py auth_api.py admin_api.py gas.py chat.py grade.py
node --input-type=module --check < worker/src/index.js

# 2. Ujian lokal penuh
./stop.sh && ./start.sh
python3 tools/test_e2e.py --target local --create-test-user

# 3. Ujian production (selepas deploy)
python3 tools/test_e2e.py --target cloud
```

Senarai semak manual:

- [ ] Daftar akaun baharu -> status menunggu -> log masuk disekat.
- [ ] Admin luluskan -> log masuk berjaya -> akaun.html memaparkan profil.
- [ ] Jemput akaun -> pautan 7 hari -> tetapkan password -> aktif.
- [ ] Tukar password -> sesi lain tamat, sesi semasa kekal.
- [ ] Admin tambah/padam event, buletin, jawatan, program, QA.
- [ ] Chat menjawab cawangan/program/event dan merekod log.
- [ ] Borang pertanyaan/ulasan muncul di panel admin.
- [ ] `/.env`, `/server.py`, `/bestari.db` pulang 404.
