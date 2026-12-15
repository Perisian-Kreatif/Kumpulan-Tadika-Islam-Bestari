# Static Repo API — Bestari

Folder ini ialah “repo API statik”: fail JSON biasa yang boleh dihoskan di mana-mana
(GitHub Pages, repo berasingan, atau pelayan ini sendiri).

## Format `events.json`

Senarai (array) objek — medan sama seperti API database:

```json
[
  {
    "title": "Hari Terbuka Bestari",
    "event_date": "2027-01-15",
    "time_text": "9:00 pagi – 12:00 tengah hari",
    "branch": "Taman Cempaka",
    "audience": "ibu_bapa",
    "description": "Keterangan ringkas event."
  }
]
```

Medan: `title` · `event_date` (YYYY-MM-DD) · `time_text` · `branch` ·
`audience` (`umum` | `ibu_bapa` | `guru`) · `description`.
Format yang sama dipakai untuk `bulletins.json` dan `jobs.json`
(rujuk skrip eksport untuk struktur penuh setiap satu).

## Cara guna sebagai sumber event

1. **Paling mudah (repo ini sendiri):** pelayan menyajikan fail ini di
   `/static-api/events.json`. Bila database kosong/tidak dapat dihubungi,
   frontend akan guna fail ini secara automatik.
2. **Repo statik berasingan (disyorkan, tanpa Cloudflare):** tolak fail ini ke
   repo GitHub, kemudian tetapkan dalam pelayar salah satu:
   - jsDelivr (CDN percuma, CORS terbuka):
     `localStorage.setItem('staticApiBase','https://cdn.jsdelivr.net/gh/<user>/<repo>@main/static-api')`
   - GitHub Pages:
     `localStorage.setItem('staticApiBase','https://<user>.github.io/<repo>/static-api')`
   Frontend akan utamakan `…/events.json` dari sumber tersebut.

   **Google Drive pautan share tidak sesuai** sebagai API — pautan itu membuka
   halaman viewer HTML (bukan JSON mentah) dan Drive tidak menghantar header
   CORS, jadi fetch dari pelayar akan disekat. Cloudflare juga tidak wajib;
   ia hanya pilihan kemudian sebagai proksi/CDN/domain sendiri.

## Kemas kini dari panel admin

Jalankan skrip eksport — ia membaca SQLite dan menulis semula ketiga-tiga fail:

```
python3 tools/export_static.py
```

Kemudian komit & tolak fail `static-api/*.json` ke repo statik anda.
Kemas kini oleh itu mengambil masa satu commit/push (dan cache CDN),
berbeza dengan panel admin yang terpapar serta-merta melalui database.
