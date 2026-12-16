# Arkitektur Akaun & Keselamatan — Bestari (dilaksanakan)

Status: **sudah dilaksanakan** dalam `auth_api.py` (lokal) dan
`worker/src/index.js` (production). Kedua-dua backend menggunakan kontrak API
dan bentuk data yang sama. GAS/Sheets hanya cermin laporan.

## 1. Peranan

| Peranan | Siapa | Akses |
|---|---|---|
| `admin` | Pentadbir / pemilik sistem | Panel admin penuh: kelulusan akaun, kandungan, ulasan, laporan, audit |
| `guru` | Guru tadika/taska | Halaman akaun: profil, hebahan guru |
| `ibu_bapa` | Ibu bapa/penjaga | Halaman akaun: profil, hebahan ibu bapa |
| Tetamu | Pelawat awam | Laman awam, borang pertanyaan, chat, ulasan |

Tiga peranan + tetamu mencukupi. Jangan tambah peranan baharu selagi keperluan
sebenar belum muncul.

## 2. Status akaun

```text
menunggu  -> aktif      (admin luluskan; peranan boleh diselaraskan)
menunggu  -> ditolak    (admin tolak + sebab pilihan)
jemputan  -> aktif      (pengguna terima jemputan, tetapkan password)
aktif     -> aktif      (is_active=0 untuk nyahaktif sementara)
ditolak   -> aktif      (admin boleh luluskan semula)
```

Log masuk hanya dibenarkan apabila `status='aktif'` **dan** `is_active=1`.
Sesi lama dipadam apabila akaun ditolak atau dinyahaktifkan.

## 3. Sumber akaun & peraturan

| Sumber | Cara | Status awal | Boleh pilih admin? |
|---|---|---|---|
| `daftar` | Borang `daftar.html` | `menunggu` | Tidak |
| `google` | Google Sign-In | `menunggu`, kecuali domain dipercayai | Tidak |
| `admin` | Admin cipta di tab Akaun | `aktif` | Ya |
| `jemputan` | Admin jana pautan 7 hari | `jemputan` | Tidak (guru/ibu_bapa) |

Peraturan penting:

- Daftar sendiri hanya menerima `guru` atau `ibu_bapa`; nilai lain jatuh ke
  `ibu_bapa`.
- Emel unik (case-insensitive). Akaun Google dipautkan melalui `google_sub`
  atau padanan emel.
- Emel dalam `GOOGLE_TRUSTED_DOMAINS` (asingkan dengan koma) terus aktif.
- Jemputan: token rawak 32 bait, disimpan sebagai hash SHA-256, sah 7 hari,
  hanya boleh digunakan sekali.
- Admin boleh menetapkan semula password; password sementara dipaparkan sekali
  dan `must_change=1` ditetapkan.

## 4. Kata laluan & sesi

| Item | Pelaksanaan |
|---|---|
| Hash password | PBKDF2-HMAC-SHA256, 100,000 iterasi, salt rawak 16 bait |
| Perbandingan | Masa tetap (`hmac.compare_digest` / XOR constant-time) |
| Token sesi | 32 bait rawak; pelayan simpan hash SHA-256 sahaja |
| Hayat sesi | 7 hari |
| Log masuk | Had 5 percubaan gagal / 5 minit / IP |
| Chat | Had 10 mesej / minit / IP |
| Audit | `audit_log`: pelaku, sasaran, tindakan, butiran, negara, masa |

`public_user()` hanya memulangkan: `id, email, name, role, status, is_active,
must_change, phone, avatar, google_linked, created_at, last_login_at`
(+ medan admin-view). Hash, salt, `google_sub` dan token **tidak pernah**
dihantar ke pelayar.

## 5. Aliran kerja

### 5.1 Daftar sendiri

```text
Pelawat isi daftar.html
  -> POST /api/auth/register
  -> users(status=menunggu, source=daftar, requested_role=guru|ibu_bapa)
  -> audit register + cermin GAS (tanpa rahsia)
  -> respons: "Pendaftaran diterima, tunggu kelulusan"

Admin buka admin.html > tab Akaun
  -> nampak senarai menunggu (nama, emel, peranan diminta, sumber)
  -> Luluskan (pilih peranan akhir) -> POST /api/admin/users/approve
  -> atau Tolak + sebab               -> POST /api/admin/users/reject

Pengguna log masuk -> POST /api/auth/login
  -> status=aktif & is_active=1 -> token sesi + user
```

### 5.2 Jemputan

```text
Admin tab Akaun > Jemput akaun
  -> POST /api/admin/users/invite {name,email,role}
  -> users(status=jemputan) + invite_tokens(hash, tamat 7 hari)
  -> respons: /daftar.html?invite=<token>  (disalin, dihantar manual)

Pengguna buka pautan
  -> POST /api/auth/accept-invite {token, password, name?}
  -> token sah -> users(status=aktif), token dimakan
  -> respons: token sesi + user (terus log masuk)
```

### 5.3 Google Sign-In

```text
Butang Google -> credential
  -> POST /api/auth/google
  -> sahkan aud, email_verified, iss melalui tokeninfo
  -> cari google_sub, kemudian emel
  -> jika tiada: cipta users(source=google, status=menunggu|aktif)
  -> jika menunggu: mesej "menunggu kelulusan admin"
  -> jika aktif: token sesi + user
```

### 5.4 Profil & password

```text
akaun.html
  -> GET  /api/auth/me
  -> POST /api/auth/profile {name, phone, avatar?}
       avatar: data:image/(png|jpeg|webp);base64, maks 400KB
  -> POST /api/auth/change-password {current_password, new_password}
       password semasa disemak; sesi lain dipadam; sesi semasa kekal
```

### 5.5 Admin mengurus akaun

| Tindakan | Endpoint | Kesan |
|---|---|---|
| Cipta akaun | `POST /api/admin/users` | Terus `aktif`, source `admin` |
| Jemput | `POST /api/admin/users/invite` | `jemputan` + token 7 hari |
| Luluskan | `POST /api/admin/users/approve` | `aktif`, rekod `approved_by/at` |
| Tolak | `POST /api/admin/users/reject` | `ditolak`, sesi dipadam |
| Aktif/nyahaktif | `POST /api/admin/users/status` | `is_active` 0/1 |
| Reset password | `POST /api/admin/users/reset` | Password sementara + `must_change=1` |

Semua tindakan menulis ke `audit_log` dan (jika GAS dikonfigurasi) menghantar
cermin laporan tanpa rahsia.

## 6. Skema pangkalan data

Jadual akaun (sama di SQLite dan D1):

```text
users(id, email UNIQUE, name, role, requested_role, status, source,
      password_hash, salt, iterations, google_sub, phone, avatar,
      is_active, must_change, approved_by, approved_at, reject_reason,
      last_login_at, created_at, updated_at)

sessions(token_hash PK, user_id, expires_at, created_at)

invite_tokens(token_hash PK, user_id, expires_at, consumed_at, created_at)

audit_log(id, actor_id, actor_email, target_id, target_email,
          action, detail, country, created_at)
```

Migrasi ringan (`db.py` / `ensureSchema`) menambah kolum baharu pada DB lama
tanpa memadam data.

## 7. Google Sign-In (lokal)

1. Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID
   (Web application).
2. Authorized JavaScript origins:
   `https://perisian-kreatif.github.io` dan `http://localhost:6765`.
3. Isi dalam `.env`:

   ```env
   GOOGLE_CLIENT_ID_PUBLIC=xxxxx.apps.googleusercontent.com
   GOOGLE_TRUSTED_DOMAINS=bestari.edu.my
   GOOGLE_NEW_ROLE=ibu_bapa
   ```

4. Untuk production, tetapkan pemboleh ubah yang sama dalam `worker/wrangler.toml`
   (`GOOGLE_CLIENT_ID_PUBLIC`, `GOOGLE_TRUSTED_DOMAINS`, `GOOGLE_NEW_ROLE`).

Client ID ialah pengecam awam, bukan rahsia. Client secret tidak diperlukan
untuk aliran ID token ini.

## 8. Kos

Semua komponen menggunakan pelan percuma: GitHub Pages, Cloudflare Workers,
Cloudflare D1, SQLite, Google Sheets (cermin pilihan) dan chat peraturan.
Tiada API AI berbayar dan tiada penghantaran e-mel automatik.
