"""Chatbot Bestari tempatan (tanpa API luar) — peraturan + data DB + waktu solat.

Nada jawapan: mesra, ringkas dan menenangkan — sesuai untuk ibu bapa dan guru.
Setiap jawapan disertai cadangan soalan susulan supaya pengguna tidak keliru.
"""
import random
import re

from db import content, rows
from prayer import answer as prayer_answer

STOPWORDS = {"taman", "bestari", "islam", "tadika", "taska", "dan", "yang", "di", "ke", "ada",
             "cawangan", "senarai", "senaraikan", "branch", "mana", "kat"}
PRAYER_SUGGEST = ["Waktu solat esok", "Cara mendaftar", "Senaraikan cawangan"]
BRANCH_SUGGEST = ["Cara mendaftar", "Senaraikan cawangan"]


def has(text: str, *words: str) -> bool:
    """Padanan perkataan penuh (elak 'hi' memadankan 'hijri', 'kata' memadankan 'kata laluan')."""
    return any(re.search(rf"(?<![a-z]){re.escape(w)}(?![a-z])", text) for w in words)


def match_branch(text):
    best, score = None, 0
    for b in content()["branches"]:
        hay = (b["name"] + " " + b["address"]).lower()
        s = sum(1 for w in set(re.findall(r"[a-z]{3,}", text)) - STOPWORDS if w in hay)
        if s > score:
            best, score = b, s
    return best if score else None


def match_dynamic(t):
    best, score = None, 0
    for r in rows("SELECT * FROM qa_dynamic WHERE active=1"):
        keys = [k.strip().lower() for k in re.split(r"[,;]", r["keywords"] or "") if k.strip()]
        if not keys:
            keys = [w for w in re.findall(r"[a-z]{3,}", (r["question"] or "").lower()) if w not in STOPWORDS]
        s = sum(1 for k in keys if k and k in t)
        if s > score:
            best, score = r, s
    return best["answer"] if best and score else None


def chat_reply(message):
    t = (message or "").strip().lower()
    if not t:
        return ("Taip soalan anda — saya boleh bantu tentang cawangan, program, pendaftaran, "
                "event, buletin dan waktu solat."), "empty", ["Waktu solat hari ini", "Senaraikan cawangan"]

    if re.search(r"(assalamualaikum|salam|hello|helo|hi|hai)\b", t) or "selamat" in t:
        return ("Salam! 👋 Saya Pembantu Bestari. Saya boleh bantu cari cawangan, program "
                "Taska/Tadika/Pratahfiz, waktu solat, event, buletin atau cara mendaftar."), \
            "greeting", ["Waktu solat hari ini", "Senaraikan cawangan", "Cara mendaftar", "Event semasa"]

    if has(t, "terima kasih", "thank"):
        return "Sama-sama 😊 Jika perlukan bantuan lain, tanya sahaja — saya di sini 24 jam.", \
            "thanks", ["Cara mendaftar", "Senaraikan cawangan"]

    # Waktu solat didahulukan supaya soalan seperti "subuh" tidak tersalah faham.
    p = prayer_answer(t)
    if p:
        return p, "prayer", PRAYER_SUGGEST

    b = match_branch(t)  # soalan cawangan spesifik (nama kawasan) diutamakan
    if b:
        return (f"{b['name']}\nAlamat: {b['address']}\n"
                f"{'Pendaftaran: ' + b['reg'] if b['reg'] else 'No. pendaftaran: sila tanya cawangan'} · Sejak {b['since']}"), \
            "branch", BRANCH_SUGGEST

    if has(t, "pratahfiz", "tahfiz", "hafaz", "hafazan"):
        return ("Pratahfiz ialah program pengenalan hafazan untuk anak Tadika: surah pilihan Juz Amma, "
                "azan, nasyid dan adab harian."), "pratahfiz", ["Umur Tadika & Taska", "Cara mendaftar"]

    if has(t, "aktiviti", "activity", "main apa"):
        pool = content()["activities"]
        text = random.choice(pool) if pool else "bermain sambil belajar"
        return "Aktiviti hari ini: " + text, "activity", ["Kata semangat lain", "Cara mendaftar"]

    if has(t, "kata semangat", "semangat", "quote", "motivasi"):
        pool = content()["quotes"]
        return random.choice(pool) if pool else "Teruskan usaha — anak belajar daripada kita.", \
            "quote", ["Aktiviti anak hari ini", "Senaraikan cawangan"]

    if has(t, "daftar", "mendaftar", "pendaftaran", "yuran", "fee", "harga", "kemasukan", "syarat", "enrol"):
        return ("Cara mendaftar: 1) Pilih cawangan, 2) Isi borang “Tanya pendaftaran”, "
                "3) Pihak cawangan akan hubungi anda. Yuran berbeza mengikut cawangan dan umur anak — "
                "tanya cawangan pilihan anda untuk kadar terkini."), \
            "register", ["Senaraikan cawangan", "Umur Tadika & Taska"]

    if has(t, "taska", "3 bulan", "bawah 4"):
        return ("Taska untuk anak 3 bulan hingga 4 tahun: asuhan penuh kasih sayang, doa harian, "
                "pengenalan adab dan bermain sambil belajar."), "taska", ["Umur Tadika & Taska", "Cara mendaftar"]

    if has(t, "tadika", "4 – 6", "4-6", "umur", "age"):
        return ("Tadika untuk anak 4 hingga 6 tahun: Bahasa Inggeris dan Bahasa Malaysia, pendidikan Islam, "
                "dan persediaan ke sekolah rendah."), "tadika", ["Cara mendaftar", "Senaraikan cawangan"]

    if has(t, "event", "acara", "sambutan"):
        ev = rows("SELECT title,event_date,branch FROM events WHERE event_date>=date('now','+8 hours') "
                  "ORDER BY event_date LIMIT 5")
        if not ev:
            return "Belum ada event semasa yang diumumkan. Semak bahagian Papan Pengumuman ya.", \
                "events", ["Buletin terkini", "Cara mendaftar"]
        return "Event semasa:\n" + "\n".join(
            f"• {e['event_date']} — {e['title']} ({e['branch'] or 'semua cawangan'})" for e in ev), \
            "events", ["Buletin terkini", "Jawatan kosong"]

    if has(t, "jawatan", "kerja kosong", "kerjaya", "vacancy", "job"):
        jb = rows("SELECT title,branch,closing_date FROM jobs WHERE active=1 "
                  "AND (closing_date='' OR closing_date>=date('now','+8 hours')) ORDER BY id DESC LIMIT 5")
        if not jb:
            return "Tiada jawatan kosong pada masa ini. Terima kasih atas minat anda kepada Bestari.", \
                "jobs", ["Senaraikan cawangan", "Buletin terkini"]
        return "Jawatan kosong:\n" + "\n".join(
            f"• {j['title']} — {j['branch'] or 'sila tanya'}"
            + (f" (tutup {j['closing_date']})" if j["closing_date"] else "") for j in jb), \
            "jobs", ["Cara mendaftar", "Senaraikan cawangan"]

    if has(t, "buletin", "hebahan", "pengumuman"):
        bu = rows("SELECT title,audience FROM bulletins ORDER BY pinned DESC, id DESC LIMIT 5")
        if not bu:
            return "Belum ada buletin terkini. Hebahan ibu bapa & guru akan dipaparkan di Papan Pengumuman.", \
                "bulletins", ["Event semasa", "Jawatan kosong"]
        return "Buletin terkini:\n" + "\n".join(
            f"• {b['title']} [{b['audience']}]" for b in bu), "bulletins", ["Event semasa", "Jawatan kosong"]

    if has(t, "telefon", "phone", "hubungi", "whatsapp", "contact"):
        return ("Buat masa ini nombor telefon cawangan belum dipaparkan di laman. Isi borang pendaftaran "
                "dan tulis soalan anda — pihak cawangan akan hubungi anda semula."), \
            "contact", ["Cara mendaftar", "Senaraikan cawangan"]

    if has(t, "cawangan", "alamat", "lokasi", "di mana", "branch", "senarai"):
        return "Cawangan kami:\n" + "\n".join(
            f"• {x['name']} — {x['address']}" for x in content()["branches"]), \
            "branches", ["Cara mendaftar", "Umur Tadika & Taska"]

    for p in content()["programs"]:  # program baharu dari DB/admin
        if p["title"].lower() in t or p["id"].lower() in t:
            return f"{p['title']} ({p['age']}): " + "; ".join(p["points"]), \
                "program", ["Cara mendaftar", "Senaraikan cawangan"]

    dyn = match_dynamic(t)
    if dyn:
        return dyn, "dynamic", ["Cara mendaftar", "Waktu solat hari ini"]

    return ("Maaf, saya belum faham soalan itu. Saya boleh bantu tentang cawangan, program "
            "(Taska/Tadika/Pratahfiz), waktu solat, event, buletin, jawatan kosong dan cara mendaftar. "
            "Cuba tanya salah satu, atau isi borang “Tanya pendaftaran”."), \
        "fallback", ["Senaraikan cawangan", "Cara mendaftar", "Waktu solat hari ini"]
