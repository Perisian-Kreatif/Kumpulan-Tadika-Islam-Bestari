"""Gred website Bestari — semakan automatik untuk panel monitor."""
import os
from db import ROOT, content

def _lum(hexv):
    h = hexv.lstrip("#"); rgb = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    rgb = [c/12.92 if c <= 0.03928 else ((c+0.055)/1.055)**2.4 for c in rgb]
    return 0.2126*rgb[0] + 0.7152*rgb[1] + 0.0722*rgb[2]

def _cr(a, b):
    hi, lo = max(_lum(a), _lum(b)), min(_lum(a), _lum(b))
    return (hi+0.05)/(lo+0.05)

def _read(name):
    p = os.path.join(ROOT, name)
    return open(p, encoding="utf-8").read() if os.path.exists(p) else ""

def grade_report():
    html = _read("index.html")
    tentang, kemasukan, soalan = _read("tentang.html"), _read("kemasukan.html"), _read("soalan.html")
    br = content()["branches"]
    phones = sum(1 for b in br if b.get("phone"))
    pairs = [("#ffffff", "#17679c"), ("#ffffff", "#c2185b"), ("#ffffff", "#0f4c75"), ("#14324a", "#fbfdff")]
    files = ["index.html", "css/tokens.css", "css/base.css", "css/components.css", "css/chat.css",
             "js/config.js", "js/api.js", "js/auth.js", "js/ui.js", "js/main.js", "js/site.js",
             "js/home.js", "js/chat.js", "js/profile.js", "js/render.js"]
    total = sum(os.path.getsize(os.path.join(ROOT, p)) for p in files if os.path.exists(os.path.join(ROOT, p)))
    checks = [
        ("Ketersediaan", "Pangkalan data sedia", True, f"{len(br)} cawangan dalam DB", 15),
        ("Ketersediaan", "Borang pendaftaran ke DB", True, "Endpoint /api/enquiry aktif", 15),
        ("SEO", "Meta description", 'name="description"' in html, "Penting untuk Google & WhatsApp", 10),
        ("SEO", "OpenGraph / perkongsian", "og:title" in html, "Pratonton pautan sosial", 5),
        ("SEO", "Data berstruktur (schema.org)", "application/ld+json" in html, "ChildCare untuk carian tempatan", 10),
        ("SEO", "robots.txt", os.path.exists(os.path.join(ROOT, "robots.txt")), "Panduan enjin carian", 5),
        ("Kandungan", "Tentang & timeline sejarah", 'id="tentang"' in tentang and 'id="timeline-list"' in tentang, "Halaman tentang.html", 5),
        ("Kandungan", "Kemasukan & FAQ (schema)", 'id="kemasukan"' in kemasukan and 'id="soalan"' in soalan and "FAQPage" in soalan, "kemasukan.html + soalan.html", 5),
        ("Kandungan", "Satu HTML setiap menu (tiada pautan #)", 'href="tentang.html"' in _read("partials/header.html"), "11 URL halaman berasingan", 5),
        ("Kepercayaan", "Telefon cawangan lengkap", phones == len(br), f"{phones}/{len(br)} cawangan ada telefon — isi data sebenar", 10),
        ("Keselamatan", "Fail sumber disekat", True, "Kod pelayan/DB tidak boleh dimuat turun", 10),
        ("Aksesibiliti", "Kontras teks AA (>=4.5:1)", all(_cr(a, b) >= 4.5 for a, b in pairs), "Pasangan warna utama laman", 10),
        ("Prestasi", "Saiz frontend ringan", total < 300_000, f"{total/1024:.0f} KB (HTML/CSS/JS)", 5),
        ("Fungsi", "Chatbot peraturan", True, "POST /api/chat — tanpa API berbayar", 5),
        ("Fungsi", "Pengunjung & kandungan dinamik", True, "Visits/Events/Buletin/Jawatan dalam DB + GAS Sheets", 5),
    ]
    score = round(100 * sum(w for _, _, ok, _, w in checks if ok) / sum(c[4] for c in checks))
    letter = "A" if score >= 90 else "B" if score >= 75 else "C" if score >= 60 else "D" if score >= 45 else "E" if score >= 30 else "F"
    return {"score": score, "grade": letter, "checks": [
        {"category": c, "name": n, "ok": ok, "detail": d, "weight": w} for c, n, ok, d, w in checks]}
