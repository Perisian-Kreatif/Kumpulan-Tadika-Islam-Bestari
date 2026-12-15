"""Chatbot Bestari tempatan (tanpa API luar) — peraturan + soalan dynamic DB/Sheets."""
import random, re
from db import content, rows

STOPWORDS = {"taman", "bestari", "islam", "tadika", "taska", "dan", "yang", "di", "ke", "ada",
             "cawangan", "senarai", "senaraikan", "branch", "mana", "kat"}

def match_branch(text):
    best, score = None, 0
    for b in content()["branches"]:
        hay = (b["name"] + " " + b["address"]).lower()
        s = sum(1 for w in set(re.findall(r"[a-z]{3,}", text)) - STOPWORDS if w in hay)
        if s > score: best, score = b, s
    return best if score else None

def match_dynamic(t):
    best, score = None, 0
    for r in rows("SELECT * FROM qa_dynamic WHERE active=1"):
        keys = [k.strip().lower() for k in re.split(r"[,;]", r["keywords"] or "") if k.strip()]
        if not keys:
            keys = [w for w in re.findall(r"[a-z]{3,}", (r["question"] or "").lower()) if w not in STOPWORDS]
        s = sum(1 for k in keys if k and k in t)
        if s > score: best, score = r, s
    return best["answer"] if best and score else None

def chat_reply(message):
    t = (message or "").strip().lower()
    if not t:
        return "Taip soalan anda tentang cawangan, program atau pendaftaran.", "empty", []
    if any(k in t for k in ("salam", "hello", "hi", "hai", "selamat")):
        return ("Assalamualaikum! Saya pembantu Bestari. Saya boleh bantu cari cawangan, program "
                "Taska/Tadika/Pratahfiz, event, buletin atau cara mendaftar."), "greeting", ["Senaraikan cawangan", "Event semasa", "Cara mendaftar"]
    if "terima kasih" in t or "thank" in t:
        return "Sama-sama. Jika perlukan bantuan lain, tanya sahaja saya.", "thanks", ["Cara mendaftar", "Senaraikan cawangan"]
    b = match_branch(t)  # soalan cawangan spesifik (nama kawasan) diutamakan
    if b:
        return (f"{b['name']}\nAlamat: {b['address']}\n"
                f"{'Pendaftaran: ' + b['reg'] if b['reg'] else 'No. pendaftaran: sila tanya cawangan'} · Sejak {b['since']}"), "branch", ["Cara mendaftar", "Senaraikan cawangan"]
    if "pratahfiz" in t or "tahfiz" in t or "hafaz" in t:
        return ("Pratahfiz ialah program pengenalan hafazan untuk anak Tadika: surah pilihan Juz Amma, "
                "azan, nasyid dan adab harian."), "pratahfiz", ["Umur Tadika & Taska", "Cara mendaftar"]
    if "aktiviti" in t or "activity" in t or "main apa" in t:
        return "Aktiviti hari ini: " + random.choice(content()["activities"]), "activity", ["Kata semangat lain", "Cara mendaftar"]
    if "kata" in t or "semangat" in t or "quote" in t:
        return random.choice(content()["quotes"]), "quote", ["Aktiviti anak hari ini", "Senaraikan cawangan"]
    if any(k in t for k in ("daftar", "mendaftar", "yuran", "fee", "harga", "kemasukan", "syarat")):
        return ("Cara mendaftar: 1) Pilih cawangan, 2) Isi borang “Tanya pendaftaran” di laman ini, "
                "3) Pihak cawangan akan hubungi anda. Yuran berbeza mengikut cawangan — tanya cawangan pilihan anda untuk kadar terkini."), "register", ["Senaraikan cawangan", "Umur Tadika & Taska"]
    if "taska" in t or "3 bulan" in t or "bawah 4" in t:
        return ("Taska untuk anak 3 bulan hingga 4 tahun: asuhan penuh kasih sayang, doa harian, "
                "pengenalan adab dan bermain sambil belajar."), "taska", ["Umur Tadika & Taska", "Cara mendaftar"]
    if "tadika" in t or "4 – 6" in t or "4-6" in t or "umur" in t or "age" in t:
        return ("Tadika untuk anak 4 hingga 6 tahun: Bahasa Inggeris dan Bahasa Malaysia, pendidikan Islam, "
                "dan persediaan ke sekolah rendah."), "tadika", ["Cara mendaftar", "Senaraikan cawangan"]
    if any(k in t for k in ("event", "acara", "sambutan")):
        ev = rows("SELECT title,event_date,branch FROM events WHERE event_date>=date('now') ORDER BY event_date LIMIT 5")
        if not ev: return "Belum ada event semasa yang diumumkan. Semak bahagian Event di laman utama.", "events", ["Buletin terkini", "Cara mendaftar"]
        return "Event semasa:\n" + "\n".join(f"• {e['event_date']} — {e['title']} ({e['branch'] or 'semua cawangan'})" for e in ev), "events", ["Buletin terkini", "Jawatan kosong"]
    if any(k in t for k in ("jawatan", "kerja kosong", "kerjaya", "vacancy", "job")):
        jb = rows("SELECT title,branch,closing_date FROM jobs WHERE active=1 AND (closing_date='' OR closing_date>=date('now')) ORDER BY id DESC LIMIT 5")
        if not jb: return "Tiada jawatan kosong pada masa ini. Terima kasih atas minat anda kepada Bestari.", "jobs", ["Senaraikan cawangan", "Buletin terkini"]
        return "Jawatan kosong:\n" + "\n".join(f"• {j['title']} — {j['branch'] or 'sila tanya'}" + (f" (tutup {j['closing_date']})" if j['closing_date'] else "") for j in jb), "jobs", ["Cara mendaftar", "Senaraikan cawangan"]
    if any(k in t for k in ("buletin", "hebahan", "pengumuman")):
        bu = rows("SELECT title,audience FROM bulletins ORDER BY pinned DESC, id DESC LIMIT 5")
        if not bu: return "Belum ada buletin terkini. Hebahan ibu bapa & guru akan dipaparkan di bahagian Buletin.", "bulletins", ["Event semasa", "Jawatan kosong"]
        return "Buletin terkini:\n" + "\n".join(f"• {b['title']} [{b['audience']}]" for b in bu), "bulletins", ["Event semasa", "Jawatan kosong"]
    if any(k in t for k in ("telefon", "phone", "hubungi", "whatsapp", "contact")):
        return ("Buat masa ini nombor telefon cawangan belum dipaparkan di laman. Isi borang pendaftaran "
                "dan tulis soalan anda — cawangan akan hubungi anda semula."), "contact", ["Cara mendaftar", "Senaraikan cawangan"]
    if any(k in t for k in ("cawangan", "alamat", "lokasi", "di mana", "branch", "senarai")):
        return "Cawangan kami:\n" + "\n".join(f"• {x['name']} — {x['address']}" for x in content()["branches"]), "branches", ["Cara mendaftar", "Umur Tadika & Taska"]
    for p in content()["programs"]:  # program baharu dari DB/admin
        if p["title"].lower() in t or p["id"].lower() in t:
            return f"{p['title']} ({p['age']}): " + "; ".join(p["points"]), "program", ["Cara mendaftar", "Senaraikan cawangan"]
    dyn = match_dynamic(t)
    if dyn:
        return dyn, "dynamic", ["Cara mendaftar", "Senaraikan cawangan"]
    return ("Maaf, saya faham soalan tentang cawangan, program (Taska/Tadika/Pratahfiz), event, buletin, jawatan kosong "
            "dan cara mendaftar. Cuba tanya salah satu, atau isi borang “Tanya pendaftaran”."), "fallback", ["Senaraikan cawangan", "Cara mendaftar", "Event semasa"]
