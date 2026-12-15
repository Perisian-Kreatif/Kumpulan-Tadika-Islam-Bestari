# Cadangan Arkitektur Akaun & Modulariti — Bestari

Status: cadangan untuk persetujuan. Sistem semasa: akaun D1 (PBKDF2 + sesi token),
peranan `admin` / `guru` / `ibu_bapa`, log masuk emel+password dan Google Sign-In;
admin mencipta akaun secara langsung (terus aktif). Sheets/GAS kekal cermin laporan.

## 1. Jenis akaun yang akan wujud

| Peranan | Siapa | Akses |
|---|---|---|
| `admin` | Pentadbir / pemilik sistem | Panel admin penuh: kelulusan akaun, kandungan, ulasan, dashboard |
| `guru` | Guru tadika/task | Halaman akaun: profil, hebahan guru; (masa depan) kehadiran/laporan kelas |
| `ibu_bapa` | Ibu bapa/penjaga | Halaman akaun: profil, hebahan ibu bapa, status pendaftaran anak |
| Tetamu (tiada akaun) | Pelawat awam | Laman awam, borang pertanyaan, chat AI |

Jangan tambah peranan lain (cth. kerani) selagi keperluan sebenar tidak muncul —
tiga peranan + tetamu mencukupi untuk sekarang.

## 2. HTML modular — satu halaman setiap fungsi (sudah bermula)

```
index.html          awam: hero + ringkasan dashboard
tentang.html        awam: sejarah & falsafah
cawangan.html       awam: senarai + tapis cawangan
program.html        awam: program dari DB
kemasukan.html      awam: 4 langkah pendaftaran
papan.html          awam: event + buletin (rotator di bar atas)
kerjaya.html        awam: jawatan kosong
ulasan.html         awam: ulasan + borang
soalan.html         awam: FAQ
hubungi.html        awam: borang pertanyaan (→ D1)
log-masuk.html      semua: log masuk emel/Google + daftar baharu
akaun.html          BAHARU: profil, gambar, password, bahagian ikut peranan
admin.html          admin sahaja: dashboard, kelulusan, CRUD kandungan
dev-system.html     admin sahaja: diagnostik operasi & aduan
partials/           shell dikongsi: header.html footer.html chat.html
```

Satu halaman akaun (`akaun.html`) dengan bahagian ikut peranan lebih mudah
daripada halaman berasingan setiap peranan — peranan baharu hanya menambah
satu bahagian paparan, bukan satu halaman baharu.

## 3. JS modular — satu fail setiap fungsi

Sedia ada: `main.js` (pintu masuk berurutan), `layout.js` (partials),
`app.js` (awam), `chatbot.js`, `admin.js`, `dev-system.js`, `log-masuk.js`,
`mcp-client.js` (API asas), `render.js`, `db.js` (IndexedDB cermin).

Cadangan penambahbaikan (bila dilaksanakan):

| Fail baharu | Fungsi | Menggantikan |
|---|---|---|
| `js/config.js` | URL API/Worker, Client ID Google, timeout | Tetapan tersebar dalam `mcp-client.js` |
| `js/api.js` | fetch + header auth (sesi/password), `apiGet/apiPost` | Logik berulang dalam `mcp-client.js` + `admin.js` |
| `js/auth.js` | Keadaan sesi: login emel, Google, `me`, logout, label nav | Logik login yang kini diduplikasi dalam `admin.js`, `dev-system.js`, `log-masuk.js` |
| `js/profile.js` | Borang profil, gambar (kecilkan di pelayar), tukar password | Bahagian `log-masuk.js` |
| `js/akaun.js` | Halaman akaun: profil + bahagian guru/ibu bapa | Baharu |
| `js/admin-users.js` | Senarai pengguna, cipta, kelulusan, aktif/nyahaktif, reset | Bahagian pengguna dalam `admin.js` |

Peraturan penyebab: pecahkan fail hanya apabila ia melebihi ~250 baris
atau apabila fungsi yang sama diperlukan oleh dua halaman (contohnya `auth.js`
untuk admin + dev-system + log masuk). `app.js` juga boleh dipecahkan kepada
`home.js` (kutipan/rotator) dan `board.js` (tapis papan) apabila ia tumbuh.

## 4. Proses kelulusan akaun oleh admin

```text
1. PENDAFTARAN
   a. Admin cipta terus (sedia ada)          → status AKTIF serta-merta
   b. Jemputan: admin isi nama/emel/peranan  → status JEMPUTAN (token 7 hari)
   c. Daftar sendiri (halaman log masuk):
      nama + emel + password + peranan diminta (guru/ibu_bapa sahaja —
      TIDAK BOLEH pilih admin)               → status MENUNGGU
   d. Google Sign-In pertama kali:
      emel telah wujud (pra-cipta admin)     → log masuk terus (AKTIF)
      emel baharu + pendaftaran terbuka ON   → status MENUNGGU (peranan lalai ibu_bapa)
      emel baharu + pendaftaran terbuka OFF  → ditolak: "hubungi admin"

2. SEMAKAN ADMIN (panel admin — bahagian "Kelulusan Akaun")
   - Senarai MENUNGGU dengan nama, emel, peranan diminta, sumber
     (daftar sendiri / Google / jemputan), tarikh
   - Luluskan (peranan boleh diselaraskan admin semasa meluluskan) → AKTIF
   - Tolak (nyatakan sebab pilihan)          → DITOLAK (tidak boleh log masuk)
   - Akaun sedia ada: nyahaktif / aktif semula / reset password (sedia ada)

3. NOTIFIKASI (fasa kemudian): emel automatik melalui perkhidmatan emel
   (Cloudflare Email / Resend) — buat masa ini admin maklumkan sendiri
   melalui WhatsApp/e-mel pejabat.

4. LOG AUDIT: setiap tindakan kelulusan direkodkan
   (siapa meluluskan siapa, bila, peranan akhir) dalam jadual berasingan.
```

Perubahan data diperlukan: kolum `status` (`menunggu|aktif|ditolak|jemputan`),
`peranan_diminta`, `sumber` (`admin|daftar|google|jemputan`), `approved_by`,
`approved_at` pada jadual `users`; jadual `invite_tokens` untuk jemputan;
jadual `admin_audit` untuk jejak kelulusan. Kata laluan kekal hash PBKDF2 —
tiada password dihantar ke Sheets (cermin `Pengguna` hanya nama/emel/peranan/status).

## 5. Fasa pelaksanaan yang dicadangkan

1. **Fasa 1 — Asas kelulusan:** kolum status/sumber, pendaftaran sendiri
   (status MENUNGGU), bahagian Kelulusan Akaun dalam panel admin,
   `js/auth.js` dikongsi, halaman `akaun.html` + `js/profile.js`.
2. **Fasa 2 — Bahagian peranan:** guru melihat hebahan guru + senarai kelas
   (bila sistem kelas wujud); ibu bapa melihat status pendaftaran anak
   (padanan emel/telefon dengan rekod `enquiries`).
3. **Fasa 3 — Automasi:** emel jemputan/reset, gambar profil ke Cloudflare R2
   apabila bilangan pengguna besar, audit log penuh.

## Lampiran: Mengaktifkan Google Sign-In

1. Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID
   (Web application).
2. Authorized JavaScript origins:
   `https://perisian-kreatif.github.io` dan `http://localhost:6765`.
3. Tetapkan Client ID (pengecam awam, bukan rahsia) sebagai pemboleh ubah Worker:
   `wrangler secret put GOOGLE_CLIENT_ID` (atau nilai lalai dalam
   `js/mcp-client.js` — `GOOGLE_CLIENT_ID`), kemudian redeploy.
4. Pilihan pendaftaran terbuka Google: `GOOGLE_OPEN_ROLE=ibu_bapa`
   (atau `guru`) pada Worker — jika tidak ditetapkan, hanya emel yang telah
   dicipta admin sahaja boleh log masuk via Google.
