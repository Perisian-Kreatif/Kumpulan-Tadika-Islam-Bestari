# Worker Bestari — API production (Cloudflare Workers + D1)

Worker ini menggunakan **kontrak API yang sama** dengan `server.py` +
`auth_api.py` + `admin_api.py` di lokal:

- `/api/auth/*` — daftar, terima jemputan, log masuk, Google, profil, tukar password
- `/api/admin/*` — kelulusan akaun, kandungan, laporan, audit
- `/api/*` — kandungan awam, chat peraturan, statistik, maklum balas

**Tiada API AI berbayar.** Chat menggunakan peraturan + data D1/JSON.
GAS/Sheets hanya cermin laporan (satu arah); tiada tarik data dari Sheets.

## Deploy (sekali, dalam folder `worker/`)

```bash
npx wrangler login

# Rahsia — jangan simpan dalam repo
npx wrangler secret put ADMIN_PASSWORD          # password bootstrap admin
npx wrangler secret put MONITOR_GAS_URL         # pilihan: cermin laporan
npx wrangler secret put MONITOR_GAS_SECRET      # pilihan

npx wrangler deploy
```

Wrangler akan memaparkan URL `https://bestari-chatbot.<akaun>.workers.dev`.
Tetapkan URL itu dalam `js/config.js` (atau `localStorage.setItem('bestariApiBase', ...)`).

Skema D1 dicipta secara automatik pada permintaan pertama (`ensureSchema`).
Binding D1 dan pemboleh ubah awam disediakan dalam `wrangler.toml`:

| Vars | Fungsi |
|---|---|
| `ALLOWED_ORIGIN` | Origin frontend yang dibenarkan (CORS) |
| `GOOGLE_CLIENT_ID_PUBLIC` | Client ID Google (awam, bukan rahsia) |
| `GOOGLE_NEW_ROLE` | Peranan lalai akaun Google baharu (`guru`/`ibu_bapa`) |
| `GOOGLE_TRUSTED_DOMAINS` | Domain emel yang terus aktif tanpa kelulusan |
| `BESTARI_DATA_URL` | Sumber JSON cawangan/program |
| `BESTARI_EVENTS_URL` | Fallback JSON event (jika D1 kosong) |
| `BESTARI_BULLETINS_URL` | Fallback JSON buletin |
| `BESTARI_JOBS_URL` | Fallback JSON jawatan |

## Cipta pentadbir pertama

Selepas deploy, daftar akaun biasa melalui laman, kemudian luluskan dan tukar
peranannya melalui D1 Console:

```sql
UPDATE users SET role='admin', status='aktif', is_active=1 WHERE email='admin@example.com';
```

Atau gunakan `X-Admin-Token: <ADMIN_PASSWORD>` untuk membuka panel admin dan
meluluskan akaun itu sebagai `admin`.

## Pembangunan lokal

```bash
cp .dev.vars.example .dev.vars   # jangan commit .dev.vars
npx wrangler dev
```

`.dev.vars` membolehkan ujian Worker tanpa deploy. Untuk pembangunan harian,
`python3 server.py` lebih pantas dan menggunakan SQLite.

## Ujian

```bash
cd ..
python3 tools/test_e2e.py --target cloud
python3 tools/test_e2e.py --target cloud --create-test-user
```

Ujian cloud memerlukan `E2E_ADMIN_PASSWORD` (secret Worker) atau akaun admin
sebenar melalui `E2E_ADMIN_EMAIL` + `E2E_ADMIN_PASSWORD_USER`.

## Keselamatan

- Password: PBKDF2-SHA256 100,000 iterasi + salt rawak.
- Sesi: token rawak 32 bait, disimpan sebagai hash SHA-256, tamat 7 hari.
- Had laju log masuk dan chat disimpan dalam memori Worker (per-isolate).
- Untuk perlindungan lebih kuat, aktifkan Rate Limiting pada laluan
  `/api/auth/login` dan `/api/chat` dalam dashboard Cloudflare.
- Semua respons API menetapkan `X-Content-Type-Options`, `X-Frame-Options`
  dan `Referrer-Policy`. CORS hanya membenarkan `ALLOWED_ORIGIN`.
