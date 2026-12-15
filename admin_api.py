"""Panel pantau/debug (admin) — status, kelulusan ulasan, CRUD kandungan, sync GAS."""
import json, os, platform, re, subprocess, sys, time
from db import DB_PATH, db, rows
from gas import GAS_URL, gas_pull_dashboard, gas_pull_qa, gas_push

STARTED = time.time()
DELETABLE = {"events", "bulletins", "jobs", "reviews", "qa_dynamic", "programs"}

def handle_admin(h, p, body):
    """Return True jika laluan admin telah dikendalikan."""
    if not p.startswith("/api/admin/"):
        return False
    if not h._admin_ok():
        h._send(401, {"error": "token admin tidak sah"})
        return True
    if p == "/api/admin/status":
        with db() as con:
            cnt = lambda t: con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
            vt = con.execute("SELECT COUNT(*) FROM visits WHERE date(created_at)=date('now','localtime')").fetchone()[0]
            data = {"ok": True, "uptime_seconds": int(time.time()-STARTED), "gas_configured": bool(GAS_URL),
                    "db_size_kb": round(os.path.getsize(DB_PATH)/1024, 1) if os.path.exists(DB_PATH) else 0,
                    "counts": {"enquiries": cnt("enquiries"),
                               "reviews_pending": con.execute("SELECT COUNT(*) FROM reviews WHERE status='pending'").fetchone()[0],
                               "reviews_approved": con.execute("SELECT COUNT(*) FROM reviews WHERE status='approved'").fetchone()[0],
                               "chat": cnt("chat_logs"), "errors": cnt("error_logs"), "qa_dynamic": cnt("qa_dynamic"),
                               "visits_total": cnt("visits"), "visits_today": vt,
                               "events": cnt("events"), "bulletins": cnt("bulletins"), "jobs": cnt("jobs"),
                               "programs": cnt("programs"),
                               "enquiries_new": con.execute("SELECT COUNT(*) FROM enquiries WHERE status='baru'").fetchone()[0],
                               "reviews_low": con.execute("SELECT COUNT(*) FROM reviews WHERE rating<=2").fetchone()[0],
                               "chat_unanswered": con.execute("SELECT COUNT(*) FROM chat_logs WHERE intent='fallback'").fetchone()[0],
                               "dev_reports_new": con.execute("SELECT COUNT(*) FROM dev_reports WHERE status='baru'").fetchone()[0]},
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
                    "programs": rows("SELECT * FROM programs ORDER BY title")}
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
    elif p == "/api/admin/gas-pull":
        try: h._send(200, {"ok": True, "soalan": gas_pull_qa()})
        except Exception as e: h._send(400, {"ok": False, "error": str(e)})
    elif p == "/api/admin/gas-pull-data":
        try: h._send(200, {"ok": True, "counts": gas_pull_dashboard()})
        except Exception as e: h._send(400, {"ok": False, "error": str(e)})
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
        def _git(*args):
            try:
                return subprocess.run(["git", *args], cwd=os.path.dirname(os.path.abspath(__file__)),
                                      capture_output=True, text=True, timeout=5).stdout.strip()
            except Exception:
                return ""
        env_keys = ["BESTARI_ADMIN_PASSWORD", "BESTARI_GAS_URL", "BESTARI_GAS_SECRET",
                    "GITHUB_REPO_URL", "GITHUB_TOKEN", "NVIDIA_API_KEY"]
        with db() as con:
            tables = {r["name"]: con.execute(f"SELECT COUNT(*) FROM {r['name']}").fetchone()[0]
                      for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name!='sqlite_sequence' ORDER BY name")}
        root = os.path.dirname(os.path.abspath(__file__))
        size = lambda fn: round(os.path.getsize(os.path.join(root, fn)) / 1024, 1) if os.path.exists(os.path.join(root, fn)) else 0
        h._send(200, {
            "ok": True,
            "system": {"platform": platform.system() + " " + platform.release(), "python": sys.version.split()[0],
                       "pid": os.getpid(), "uptime_seconds": int(time.time() - STARTED), "root": root},
            "env": {k: bool(os.environ.get(k)) for k in env_keys},
            "database": {"tables": tables, "size_kb": size("bestari.db"), "log_kb": size("server.log")},
            "git": {"branch": _git("branch", "--show-current"), "head": _git("log", "-1", "--oneline"),
                    "remote": _git("remote", "get-url", "origin"),
                    "dirty": len([l for l in _git("status", "--porcelain").splitlines() if l.strip()])},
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
