# PROJECT BRIEF — Kumpulan Tadika Islam Bestari / Sistem Bestari

Status: **draf untuk pengesahan klien** · Tarikh: 2026-12-16 · Slug: `tadika-bestari`
Rujukan wajib: `docs/BLUEPRINT.md` (Client Flow) · Audit: `docs/AUDIT-DOD.md`

> Dokumen ini mengikat skop. Jangan tambah ciri yang tidak berkait dengan tier
> USP yang klien pilih. Angka yang belum diukur ditanda **belum diukur** —
> jangan reka.

## 1. Kelayakan (flow)

- **Screening:** GO — rekod klien (`client/tadika-bestari.json`) menunjukkan
  `setuju: ya` dan tier 1–4 dipilih. Butiran kekerapan, bilangan pengguna
  harian dan satu proses paling sakit **belum direkod** — sahkan dalam M3.
- **Proses tunggal fasa 1:** pendaftaran murid + akaun ibu bapa + hebahan
  (kemasukan, papan pengumuman, ulasan). Modul kandungan lain menyokong proses
  yang sama; tiada modul kewangan/gaji/kehadiran staf.
- **Kekerapan:** harian semasa musim pendaftaran; hebahan mingguan/bulanan
  (anggaran, perlu disahkan).
- **Pengguna:** 40 staf, 200 ahli, 5–6 cawangan (rekod klien).
- **Soalan penentu ("guna tanpa diingatkan"):** disasarkan **ya**; diukur
  semasa ujian lapangan M3 (sasaran kadar guna ≥70%).
- **Telefon/internet:** ada (rekod klien).

## 2. Masalah dan punca

**Masalah (ayat klien, verbatim):**

> "Kekangan pengurusan maklumat dan berikutan banyak tadika ada 5-6 cawangan dan
> taska, berbagai tugas dan jadual telah menjadi kebiasaan sehingga mungkin mampu
> menggugat majikan jika generasi cara kerja baru dan kualiti servis serta
> IMPAK ELAUN/UPAH pekerja tak setimpal rentetan peolehan yuran/customer yang
> berkurangan."

**Pain Map:** belum dipetakan secara formal. Hipotesis awal yang perlu
disahkan dalam bengkel 30 minit:

| Langkah manual (hipotesis) | Bukti | Kesilapan biasa |
|---|---|---|
| Ibu bapa WhatsApp/telefon admin cawangan | rekod klien | mesej tertinggal, tiada rekod |
| Admin salin ke buku/Sheet berasingan setiap cawangan | 5–6 cawangan | data berganda, versi berbeza |
| Hebahan dibuat satu-satu di WhatsApp/Facebook | 200 ahli | ada yang terlepas, tarikh keliru |
| Ulasan/permohonan tidak berjejak | tiada log | tiada siapa tahu status |

**5 Whys (hipotesis):** laporan lambat → data ditaip semula → tiada satu tempat
data → borang berbeza setiap cawangan → tiada format piawai.

**Punca akar:** **data bertaburan** + **proses tidak piawai**. Faktor
**kebiasaan/latihan** dan **politik dalaman** juga wujud; sistem sahaja tidak
menyelesaikannya.

**Apa sistem ubah:** satu tempat untuk akaun, pendaftaran, hebahan dan ulasan;
kelulusan berjejak; eksport/backup; satu pautan laman untuk semua cawangan.

**Apa sistem TIDAK ubah:** gaji/elaun, kualiti servis di bilik darjah, budaya
kerja, struktur organisasi, dasar yuran.

## 3. USP

Tier dipilih klien: **1, 2, 3, 4** (tier 5 tidak dipilih).

| Tier | Nilai | Ukuran sebelum → sasaran | Status |
|---|---|---|---|
| 1 Teras | satu tempat data akaun/pendaftaran/hebahan | belum diukur → semua rekod dalam 1 DB | dibina |
| 2 Jimat masa | kelulusan akaun & hebahan pantas | belum diukur → tugas utama ≤3 klik | dibina |
| 3 Kawalan data | backup, eksport CSV/PDF, log audit | belum diukur → backup + pemulihan diuji | dibina |
| 4 Pengalaman | satu pautan, mobile, hebahan sekali | belum diukur → laman berfungsi di telefon | dibina |

**Penjimatan tahun 1:** **belum dikira** — perlu angka Pain Map dan Kos klien
(upah/jam, jam/minggu). Jangan reka angka dalam proposal.

**Ciri yang TIDAK dibina:** penggajian, kehadiran staf, kewangan/yuran,
aplikasi mudah alih asli, AI berbayar, integrasi akaun bank.

## 4. Blueprint teknikal

- **Tahap teknologi:** 2 (DB + login + peranan) — data akaun/pendaftaran
  berbilang pengguna dan perlu kelulusan admin.
- **Stack:** HTML/CSS/JS vanilla; lokal Python stdlib + SQLite; production
  Cloudflare Workers + D1; GAS/Sheets sebagai cermin laporan pilihan.
- **Pengguna/peranan:** awam, `ibu_bapa`, `guru`, `admin`.
- **Data minimum:** nama, emel, telefon, umur anak, cawangan, mesej, ulasan,
  log lawatan. **Tiada** IC, alamat penuh atau dokumen kanak-kanak.
- **Notifikasi:** e-mel segera + ringkasan harian melalui GAS (`NOTIFY_EMAIL`,
  percuma); panel admin sentiasa memaparkan amaran.
- **Laporan:** CSV (Excel/Sheets) + cetak PDF dari panel admin.
- **Log audit:** `audit_log` — siapa ubah apa, bila.
- **Backup:** `tools/backup_db.py` (SQLite) + D1 Time Travel/export.
- **Rollback:** Git + D1 Time Travel; tiada deploy berasingan untuk lokal.
- **Privasi:** HTTPS, rahsia dalam env/secret, semak peranan di pelayan,
  klien boleh eksport data.

## 5. Milestone

| M | Status | Nota |
|---|---|---|
| M0 Kelayakan | **sebahagian** | Brief ini + rekod klien; screening formal & Pain Map perlu disahkan |
| M1 Prototaip | **selesai** | Satu aliran: daftar → lulus → log masuk → hebahan |
| M2 Alfa dalaman | **selesai** | Eksport, backup, audit, semakan DoD di `docs/AUDIT-DOD.md` |
| M3 Ujian lapangan | **belum** | 3–5 pengguna sebenar, 2 minggu, ukur kadar guna |
| M4 Keputusan | **belum** | Banding sebelum/selepas; lanjut / baiki / henti |
| M5 Serah | **sebahagian** | Dokumentasi ada; latihan & ujian pemulihan di lokasi belum |

## 6. Keputusan yang perlu klien sahkan

1. Satu proses fasa 1 dan bilangan pengguna harian.
2. Pain Map sebenar + angka jam/minggu untuk kira penjimatan.
3. Tier 1–4: keutamaan dan ukuran yang klien nak lihat.
4. PIC data (siapa boleh lihat/memadam) dan tempoh simpan.
5. Harga binaan RM2,000 dan penyelenggaraan RM150/bulan (rekod klien) —
   skop, kontrak dan deposit perlu ditandatangani sebelum fasa 2.
6. Alamat e-mel untuk notifikasi (`NOTIFY_EMAIL`) dan admin kedua.

**Perubahan skop/harga/kontrak tidak boleh dibuat tanpa kelulusan klien.**
