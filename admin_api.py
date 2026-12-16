"""Panel pantau/debug (admin) — status, kelulusan ulasan, CRUD kandungan, laporan."""
import json, os, platform, re, sys, time
from urllib.parse import parse_qs, urlparse
from db import DB_PATH, ROOT, db, rows
from gas import GAS_URL, gas_push

STARTED = time.time()
DELETABLE = {"events", "bulletins", "jobs", "reviews", "qa_dynamic", "programs"}

# Eksport CSV — senarai putih jadual; tiada hash/password/token dikeluarkan.
EXPORTS = {
    "akaun": ("akaun-bestari.csv",
              ["ID", "Emel", "Nama", "Peranan", "Status", "Sumber", "Aktif", "Dicipta", "Log masuk terakhir"],
              "SELECT id,email,name,role,status,source,is_active,created_at,last_login_at FROM users ORDER BY id"),
    "pertanyaan": ("pertanyaan-bestari.csv",
                   ["ID", "Ibu bapa", "Telefon", "Umur anak", "Cawangan", "Mesej", "Status", "Tarikh"],
                   "SELECT id,parent,phone,age,branch,note,status,created_at FROM enquiries ORDER BY id"),
    "ulasan": ("ulasan-bestari.csv",
               ["ID", "Nama", "Cawangan", "Rating", "Ulasan", "Status", "Tarikh"],
               "SELECT id,name,branch,rating,text,status,created_at FROM reviews ORDER BY id"),
    "chat": ("chat-bestari.csv",
             ["ID", "Soalan", "Jawapan", "Intent", "Tarikh"],
             "SELECT id,message,reply,intent,created_at FROM chat_logs ORDER BY id"),
    "lawatan": ("lawatan-bestari.csv",
                ["ID", "Path", "ID pelawat", "Negara", "Bandar", "Tarikh"],
                "SELECT id,path,visitor_id,country,city,created_at FROM visits ORDER BY id"),
    "audit": ("audit-bestari.csv",
              ["ID", "Pelaku", "Tindakan", "Sasaran", "Butiran", "Tarikh"],
              "SELECT id,actor_email,action,target_email,detail,created_at FROM audit_log ORDER BY id"),
    "ralat": ("ralat-bestari.csv",
              ["ID", "Mesej", "Sumber", "Tarikh"],
              "SELECT id,message,source,created_at FROM error_logs ORDER BY id"),
    "laporan-dev": ("laporan-dev-bestari.csv",
                    ["ID", "Jenis", "Tajuk", "Butiran", "Keutamaan", "Status", "Pelapor", "Tarikh"],
                    "SELECT id,category,title,body,priority,status,reporter,created_at FROM dev_reports ORDER BY id"),
}

def handle_admin(h, p, body):
    """Return True jika laluan admin telah dikendalikan."""
    if not p.startswith("/api/admin/"):
        return False
    if not h._admin_ok():
        h._send(401, {"error": "token admin tidak sah"})
        return True
    if p == "/api/admin/export" and h.command == "GET":
        table = parse_qs(urlparse(h.path).query).get("table", ["akaun"])[0]
        spec = EXPORTS.get(table)
        if not spec:
            h._send(400, {"error": "jenis eksport tidak sah"})
            return True
        with db() as con:
            data = [tuple(r) for r in con.execute(spec[2]).fetchall()]
        h._send_csv(spec[0], spec[1], data)
        return True
    if p == "/api/admin/status":
        with db() as con:
            cnt = lambda t: con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
            one = lambda sql, args=(): (con.execute(sql, args).fetchone() or [0])[0]
            vt = one("SELECT COUNT(*) FROM visits WHERE date(created_at)=date('now','+8 hours')")
            data = {"ok": True, "uptime_seconds": int(time.time()-STARTED), "gas_configured": bool(GAS_URL),
                    "db_size_kb": round(os.path.getsize(DB_PATH)/1024, 1) if os.path.exists(DB_PATH) else 0,
                    "counts": {"enquiries": cnt("enquiries"),
                               "reviews_pending": one("SELECT COUNT(*) FROM reviews WHERE status='pending'"),
                               "reviews_approved": one("SELECT COUNT(*) FROM reviews WHERE status='approved'"),
                               "chat": cnt("chat_logs"), "errors": cnt("error_logs"), "qa_dynamic": cnt("qa_dynamic"),
                               "visits_total": cnt("visits"), "visits_today": vt,
                               "visits_unique_total": one("SELECT COUNT(DISTINCT COALESCE(NULLIF(visitor_id,''), ip_hash)) FROM visits"),
                               "visits_unique_today": one("SELECT COUNT(DISTINCT COALESCE(NULLIF(visitor_id,''), ip_hash)) FROM visits WHERE date(created_at)=date('now','+8 hours')"),
                               "events": cnt("events"), "bulletins": cnt("bulletins"), "jobs": cnt("jobs"),
                               "programs": cnt("programs"),
                               "enquiries_new": one("SELECT COUNT(*) FROM enquiries WHERE status='baru'"),
                               "reviews_low": one("SELECT COUNT(*) FROM reviews WHERE rating<=2"),
                               "chat_unanswered": one("SELECT COUNT(*) FROM chat_logs WHERE intent='fallback'"),
                               "dev_reports_new": one("SELECT COUNT(*) FROM dev_reports WHERE status='baru'"),
                               "users_total": cnt("users"),
                               "users_pending": one("SELECT COUNT(*) FROM users WHERE status='menunggu'"),
                               "users_active": one("SELECT COUNT(*) FROM users WHERE status='aktif' AND is_active=1"),
                               "users_rejected": one("SELECT COUNT(*) FROM users WHERE status='ditolak'"),
                               "audit": cnt("audit_log")},
                    "enquiries": rows("SELECT * FROM enquiries ORDER BY id DESC LIMIT 10"),
                    "pending_reviews": rows("SELECT * FROM reviews WHERE status='pending' ORDER BY id DESC LIMIT 10"),
                    "reviews_low": rows("SELECT * FROM reviews WHERE rating<=2 ORDER BY id DESC LIMIT 10"),
                    "chat_unanswered": rows("SELECT * FROM chat_logs WHERE intent='fallback' ORDER BY id DESC LIMIT 10"),
                    "dev_reports": rows("SELECT * FROM dev_reports ORDER BY id DESC LIMIT 10"),
                    "errors": rows("SELECT * FROM error_logs ORDER BY id DESC LIMIT 10"),
                    "chat_recent": rows("SELECT message,intent,created_at FROM chat_logs ORDER BY id DESC LIMIT 10"),
                    "events": rows("SELECT * FROM events ORDER BY event_date DESC LIMIT 10"),
                    "bulletins": rows("SELECT * FROM bulletins ORDER BY id DESC LIMIT 10"),
                    "jobs": rows("SELECT * FROM jobs ORDER BY id DESC LIMIT 10"),
                    "programs": rows("SELECT * FROM programs ORDER BY title"),
                    "pending_users": rows("SELECT id,email,name,role,requested_role,source,status,created_at "
                                          "FROM users WHERE status='menunggu' ORDER BY created_at, id LIMIT 50"),
                    "audit_recent": rows("SELECT * FROM audit_log ORDER BY id DESC LIMIT 10")}
        h._send(200, data)
    elif p == "/api/admin/review":
        if body.get("action") not in ("approve", "reject") or not body.get("id"):
            h._send(400, {"error": "id/action tidak sah"}); return True
        with db() as con:
            con.execute("UPDATE reviews SET status=? WHERE id=?",
                        ("approved" if body["action"] == "approve" else "rejected", int(body["id"])))
        h._send(200, {"ok": True})
    elif p == "/api/admin/enquiry":
        if not body.get("id"): h._send(400, {"error": "id diperlukan"}); return True
        with db() as con:
            con.execute("UPDATE enquiries SET status=? WHERE id=?",
                        (str(body.get("status", "dihubungi"))[:40], int(body["id"])))
        h._send(200, {"ok": True})
    elif p == "/api/admin/qa":
        q, a = str(body.get("question", "")).strip(), str(body.get("answer", "")).strip()
        if not q or not a: h._send(400, {"error": "soalan & jawapan diperlukan"}); return True
        with db() as con:
            cur = con.execute("INSERT INTO qa_dynamic(question,keywords,answer,category) VALUES (?,?,?,?)",
                              (q[:300], str(body.get("keywords", ""))[:300], a[:2000], str(body.get("category", ""))[:80]))
        gas_push("soalan", {"soalan": q, "kata_kunci": str(body.get("keywords", "")), "jawapan": a,
                            "kategori": str(body.get("category", ""))})
        h._send(201, {"ok": True, "id": cur.lastrowid})
    elif p == "/api/admin/event":
        t = str(body.get("title", "")).strip()
        if not t: h._send(400, {"error": "tajuk diperlukan"}); return True
        row = (t[:200], str(body.get("date", ""))[:10], str(body.get("time", ""))[:60],
               str(body.get("branch", ""))[:120], str(body.get("audience", "umum"))[:40],
               str(body.get("description", ""))[:1000])
        with db() as con:
            cur = con.execute("INSERT INTO events(title,event_date,time_text,branch,audience,description) VALUES (?,?,?,?,?,?)", row)
        gas_push("event", dict(zip(("tajuk", "tarikh", "masa", "cawangan", "audien", "keterangan"), row)))
        h._send(201, {"ok": True, "id": cur.lastrowid})
    elif p == "/api/admin/bulletin":
        t = str(body.get("title", "")).strip()
        if not t: h._send(400, {"error": "tajuk diperlukan"}); return True
        pinned = 1 if body.get("pinned") else 0
        audience = str(body.get("audience", "umum"))[:40]
        template = str(body.get("template", "")).strip().lower()
        if template not in ("penting", "umum", "ibu_bapa", "guru", "event"):
            template = "penting" if pinned else ("guru" if audience == "guru" else "ibu_bapa" if audience == "ibu_bapa" else "umum")
        row = (t[:200], str(body.get("body", ""))[:2000], audience, pinned, template)
        with db() as con:
            cur = con.execute("INSERT INTO bulletins(title,body,audience,pinned,template) VALUES (?,?,?,?,?)", row)
        gas_push("buletin", dict(zip(("tajuk", "isi", "audien", "penting", "template"), row)))
        h._send(201, {"ok": True, "id": cur.lastrowid})
    elif p == "/api/admin/job":
        t = str(body.get("title", "")).strip()
        if not t: h._send(400, {"error": "tajuk jawatan diperlukan"}); return True
        row = (t[:200], str(body.get("branch", ""))[:120], str(body.get("type", ""))[:80],
               str(body.get("description", ""))[:2000], str(body.get("closing_date", ""))[:10])
        with db() as con:
            cur = con.execute("INSERT INTO jobs(title,branch,employment_type,description,closing_date) VALUES (?,?,?,?,?)", row)
        gas_push("jawatan", dict(zip(("jawatan", "cawangan", "jenis", "keterangan", "tarikh_tutup"), row)))
        h._send(201, {"ok": True, "id": cur.lastrowid})
    elif p == "/api/admin/program":
        title = str(body.get("title", "")).strip()
        if not title: h._send(400, {"error": "tajuk program diperlukan"}); return True
        pid = str(body.get("id", "")).strip().lower() or re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
        points = [x.strip() for x in re.split(r"[\r\n]+", str(body.get("points", ""))) if x.strip()]
        row = (pid[:60], title[:200], str(body.get("age", ""))[:80],
               str(body.get("color", "blue"))[:20], json.dumps(points[:12]))
        with db() as con:
            con.execute("INSERT OR REPLACE INTO programs VALUES (?,?,?,?,?)", row)
        gas_push("program", {"id": pid, "tajuk": title, "umur": row[2], "warna": row[3], "points": points})
        h._send(201, {"ok": True, "id": pid})
    elif p == "/api/admin/devinfo":
        with db() as con:
            tables = {r["name"]: con.execute(f"SELECT COUNT(*) FROM {r['name']}").fetchone()[0]
                      for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name!='sqlite_sequence' ORDER BY name")}
        size = lambda fn: round(os.path.getsize(os.path.join(ROOT, fn)) / 1024, 1) \
            if os.path.exists(os.path.join(ROOT, fn)) else 0
        h._send(200, {
            "ok": True,
            "system": {"platform": platform.system(), "python": sys.version.split()[0],
                       "uptime_seconds": int(time.time() - STARTED)},
            "env": {"admin_password_set": bool(os.environ.get("BESTARI_ADMIN_PASSWORD")),
                    "gas_configured": bool(GAS_URL),
                    "google_configured": bool(os.environ.get("GOOGLE_CLIENT_ID_PUBLIC")
                                              or os.environ.get("GOOGLE_CLIENT_ID"))},
            "database": {"tables": tables, "size_kb": size("bestari.db")},
        })
    elif p == "/api/admin/dev-report":
        t = str(body.get("title", "")).strip()
        if not t: h._send(400, {"error": "tajuk laporan diperlukan"}); return True
        category = body.get("category") if body.get("category") in ("Masalah pada laman web", "Ciri baharu dicadangkan", "Pembetulan maklumat", "Lain-lain") else "Lain-lain"
        priority = body.get("priority") if body.get("priority") in ("Rendah", "Sederhana", "Tinggi") else "Sederhana"
        with db() as con:
            cur = con.execute("INSERT INTO dev_reports(category,title,body,priority,reporter) VALUES (?,?,?,?,?)",
                              (category, t[:200], str(body.get("body", ""))[:3000], priority, "Admin"))
        gas_push("laporan_dev", {"jenis": category, "tajuk": t[:200], "penerangan": str(body.get("body", ""))[:3000], "keutamaan": priority, "pelapor": "Admin"})
        h._send(201, {"ok": True, "id": cur.lastrowid})
    elif p == "/api/admin/delete":
        table, rid = body.get("table"), body.get("id")
        if table not in DELETABLE or not rid: h._send(400, {"error": "table/id tidak sah"}); return True
        val = int(rid) if str(rid).isdigit() else str(rid)  # program guna ID teks
        with db() as con: con.execute(f"DELETE FROM {table} WHERE id=?", (val,))
        h._send(200, {"ok": True})
    else:
        h._send(404, {"error": "not found"})
    return True
