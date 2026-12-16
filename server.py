"""Pelayan Bestari — HTTP nipis (stdlib sahaja).

Satu kontrak API dengan Worker production:
  * /api/auth/*   akaun (daftar, log masuk, Google, profil, tukar password)
  * /api/admin/*  pentadbir (kelulusan akaun, kandungan, laporan, audit)
  * /api/*        kandungan awam, chat peraturan, statistik, maklum balas

Jalankan: python server.py [port]   (lalai 6765)
Modul: db.py · auth_api.py · admin_api.py · chat.py · gas.py · grade.py
"""
import json, os, random, re, sys, time
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))


def _load_dotenv():
    path = os.path.join(ROOT, ".env")
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv()

from db import DB_PATH, content, db, init_db, rows  # noqa: E402
from gas import GAS_URL, gas_push  # noqa: E402
from chat import chat_reply  # noqa: E402
import prayer  # noqa: E402
from grade import grade_report  # noqa: E402
import admin_api  # noqa: E402
import auth_api  # noqa: E402

ADMIN_PASSWORD = os.environ.get("BESTARI_ADMIN_PASSWORD") or os.environ.get("BESTARI_ADMIN_TOKEN", "")
STARTED = time.time()
ALLOWED_ORIGIN = os.environ.get("BESTARI_ALLOWED_ORIGIN", "")
BLOCKED_SUFFIXES = (".py", ".db", ".log", ".pid", ".bat", ".ps1", ".sqlite", ".sqlite3", ".jsonl")
BLOCKED_NAMES = {"server.py", "db.py", "auth_api.py", "admin_api.py", "gas.py", "chat.py",
                 "grade.py", "push.js", "push.bat", "start-mcp.bat", "start.sh", "stop.sh",
                 "opencode.json", "bestari.db", "auth.db", ".server.pid", ".env", ".env.example"}
BLOCKED_PREFIXES = ("/gas/", "/partials/", "/tools/", "/worker/", "/dev/")


def _json_bytes(obj):
    return json.dumps(obj, ensure_ascii=False).encode()


class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
                         "font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; "
                         "connect-src 'self' https://accounts.google.com; "
                         "script-src 'self' https://accounts.google.com; "
                         "frame-src 'self' https://accounts.google.com; object-src 'none'; "
                         "base-uri 'self'; frame-ancestors 'none'")
        p = urlparse(self.path).path
        if p.startswith("/assets/"):
            self.send_header("Cache-Control", "public, max-age=3600")
        else:
            # CSS/JS mesti sentiasa disemak semula supaya versi baharu
            # (cth. badge waktu solat) tidak bercampur dengan cache lama.
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _send(self, code, obj=None):
        self.send_response(code)
        if ALLOWED_ORIGIN:
            self.send_header("Access-Control-Allow-Origin", ALLOWED_ORIGIN)
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Admin-Token, Authorization")
            self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        if obj is not None:
            b = _json_bytes(obj)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)
        else:
            self.send_header("Content-Length", "0")
            self.end_headers()

    def _send_csv(self, filename, headers, data_rows):
        """CSV untuk Excel/Sheets: BOM UTF-8 + petikan selamat."""
        import csv, io
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\r\n")
        w.writerow(headers)
        for row in data_rows:
            w.writerow(["" if v is None else v for v in row])
        payload = ("\ufeff" + buf.getvalue()).encode("utf-8")
        self.send_response(200)
        if ALLOWED_ORIGIN:
            self.send_header("Access-Control-Allow-Origin", ALLOWED_ORIGIN)
            self.send_header("Access-Control-Expose-Headers", "Content-Disposition")
        self.send_header("Content-Type", "text/csv; charset=utf-8")
        self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _body(self):
        try:
            raw = self.rfile.read(int(self.headers.get("Content-Length", 0)) or 0)
            return json.loads(raw or b"{}")
        except Exception:
            return None

    def _admin_ok(self):
        """Kekal untuk keserasian dengan admin_api lama."""
        return bool(auth_api.admin_actor(self, ADMIN_PASSWORD))

    def do_OPTIONS(self):
        self._send(204)

    # ------------------------------------------------------------------ GET
    def do_GET(self):
        u = urlparse(self.path)
        p = u.path
        if p == "/api/health":
            return self._send(200, {"ok": True, "service": "bestari", "version": "3.0",
                                    "started_at": datetime.fromtimestamp(STARTED, timezone.utc).isoformat(),
                                    "uptime_seconds": int(time.time() - STARTED),
                                    "auth": True, "gas_configured": bool(GAS_URL)})
        if p == "/api/content":
            return self._send(200, content())
        if p == "/api/branches":
            return self._send(200, content()["branches"])
        if p == "/api/grade":
            return self._send(200, grade_report())
        if p == "/api/reviews":
            return self._send(200, rows("SELECT id,name,branch,rating,text,created_at FROM reviews "
                                        "WHERE status='approved' ORDER BY id DESC LIMIT 20"))
        if p == "/api/stats":
            with db() as con:
                uniq = "COUNT(DISTINCT COALESCE(NULLIF(visitor_id,''), ip_hash))"
                today = "date(created_at)=date('now','+8 hours')"
                vu_today = con.execute(f"SELECT {uniq} FROM visits WHERE {today}").fetchone()[0] or 0
                vu_total = con.execute(f"SELECT {uniq} FROM visits").fetchone()[0] or 0
                pv_today = con.execute("SELECT COUNT(*) FROM visits WHERE " + today).fetchone()[0] or 0
                pv_total = con.execute("SELECT COUNT(*) FROM visits").fetchone()[0] or 0
            return self._send(200, {"visitors_today": vu_today, "visitors_total": vu_total,
                                    "pageviews_today": pv_today, "pageviews_total": pv_total,
                                    "configured": True})
        if p == "/api/events":
            return self._send(200, rows("SELECT * FROM events WHERE event_date='' OR event_date>=date('now','+8 hours') "
                                        "ORDER BY event_date='', event_date, id DESC LIMIT 12"))
        if p == "/api/bulletins":
            aud = parse_qs(u.query).get("audience", [""])[0]
            if aud in ("ibu_bapa", "guru", "umum"):
                return self._send(200, rows("SELECT * FROM bulletins WHERE audience=? ORDER BY pinned DESC, id DESC LIMIT 20", (aud,)))
            return self._send(200, rows("SELECT * FROM bulletins ORDER BY pinned DESC, id DESC LIMIT 20"))
        if p == "/api/jobs":
            return self._send(200, rows("SELECT * FROM jobs WHERE active=1 AND (closing_date='' OR closing_date>=date('now','+8 hours')) "
                                        "ORDER BY closing_date='', closing_date, id DESC"))
        if p == "/api/random":
            t = parse_qs(u.query).get("type", ["quote"])[0]
            d = content()
            pool = d["activities"] if t == "activity" else d["quotes"]
            return self._send(200, {"text": random.choice(pool) if pool else ""})
        if p == "/api/prayer-times":
            date_str = parse_qs(u.query).get("date", [""])[0]
            if date_str and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date_str):
                return self._send(400, {"error": "Format tarikh: YYYY-MM-DD"})
            d = prayer.day(date_str or None)
            if not d:
                return self._send(404, {"error": "Tiada data waktu solat untuk tarikh itu (2026–2027)."})
            return self._send(200, d)
        if p.startswith("/api/auth/"):
            if auth_api.handle_auth(self, p, {}):
                return
        if p.startswith("/api/admin/"):
            if auth_api.handle_admin_users(self, p, {}, ADMIN_PASSWORD):
                return
            if admin_api.handle_admin(self, p, {}):
                return
        if p.startswith(BLOCKED_PREFIXES) or os.path.basename(p) in BLOCKED_NAMES \
                or p.lower().endswith(BLOCKED_SUFFIXES):
            return self._send(404, {"error": "not found"})
        if p.endswith(".html") or p == "/":
            fp = os.path.normpath(os.path.join(ROOT, "index.html" if p == "/" else unquote(p).lstrip("/")))
            if fp.startswith(ROOT) and os.path.isfile(fp):
                body = open(fp, encoding="utf-8").read()
                for token, fn in (("<!--HEADER-->", "header.html"), ("<!--FOOTER-->", "footer.html"),
                                  ("<!--CHAT-->", "chat.html")):
                    if token in body:
                        body = body.replace(token, open(os.path.join(ROOT, "partials", fn), encoding="utf-8").read())
                data = body.encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            return self._send(404, {"error": "not found"})
        full = os.path.normpath(os.path.join(ROOT, unquote(p).lstrip("/"))) if p != "/" else ROOT
        if not full.startswith(ROOT):
            return self._send(404, {"error": "not found"})
        if os.path.isdir(full) and p != "/" and not os.path.exists(os.path.join(full, "index.html")):
            return self._send(404, {"error": "not found"})
        super().do_GET()

    # ----------------------------------------------------------------- POST
    def do_POST(self):
        p = urlparse(self.path).path
        if p == "/mcp":
            return self._mcp()
        body = self._body()
        if body is None:
            return self._send(400, {"error": "JSON tidak sah"})

        if auth_api.handle_auth(self, p, body):
            return
        if auth_api.handle_admin_users(self, p, body, ADMIN_PASSWORD):
            return
        if admin_api.handle_admin(self, p, body):
            return

        if p in ("/api/enquiry", "/api/review"):
            return self._public_form(p, body)

        if p == "/api/chat":
            msg = str(body.get("message", "")).strip()[:500]
            reply, intent, sugg = chat_reply(msg)
            with db() as con:
                con.execute("INSERT INTO chat_logs(message,reply,intent) VALUES (?,?,?)",
                            (msg, reply[:2000], intent))
            if intent == "fallback":
                gas_push("soalan_baru", {"soalan": msg})
            return self._send(200, {"reply": reply, "intent": intent, "suggestions": sugg})

        if p == "/api/feedback":
            rating = "down" if body.get("rating") == "down" else "up"
            with db() as con:
                con.execute("INSERT INTO feedback(rating,question,answer) VALUES (?,?,?)",
                            (rating, str(body.get("question", ""))[:500], str(body.get("answer", ""))[:2000]))
            gas_push("feedback", {"rating": rating, "soalan": str(body.get("question", ""))[:500],
                                  "jawapan": str(body.get("answer", ""))[:2000]})
            return self._send(200, {"ok": True})

        if p in ("/api/visit", "/api/track"):
            ua = self.headers.get("User-Agent", "").lower()
            if not any(b in ua for b in ("bot", "crawler", "spider", "headless", "curl", "wget")):
                visitor = str(body.get("visitor_id", ""))[:80]
                with db() as con:
                    con.execute("INSERT INTO visits(path,visitor_id) VALUES (?,?)",
                                (str(body.get("path", "/"))[:200], visitor))
            return self._send(200, {"ok": True, "counted": True})

        if p == "/api/log":
            with db() as con:
                con.execute("INSERT INTO error_logs(message,source) VALUES (?,?)",
                            (str(body.get("message", ""))[:500], str(body.get("source", ""))[:200]))
            return self._send(200, {"ok": True})

        return self._send(404, {"error": "not found"})

    def _public_form(self, p, body):
        if p == "/api/enquiry":
            parent, phone = str(body.get("parent", "")).strip(), str(body.get("phone", "")).strip()
            if not parent or not phone:
                return self._send(400, {"ok": False, "error": "Nama dan no. telefon diperlukan."})
            with db() as con:
                cur = con.execute("INSERT INTO enquiries(parent,phone,age,branch,note) VALUES (?,?,?,?,?)",
                                  (parent[:120], phone[:30], str(body.get("age", ""))[:40],
                                   str(body.get("branch", ""))[:120], str(body.get("note", ""))[:1000]))
            gas_push("pendaftaran", {"id": cur.lastrowid, "nama": parent, "telefon": phone,
                                     "umur_anak": str(body.get("age", "")), "cawangan": str(body.get("branch", "")),
                                     "mesej": str(body.get("note", ""))})
            return self._send(201, {"ok": True, "id": cur.lastrowid,
                                    "message": "Pertanyaan diterima. Pihak cawangan akan menghubungi anda."})
        try:
            rating = max(1, min(5, int(body.get("rating", 5))))
        except Exception:
            rating = 5
        name, text = str(body.get("name", "")).strip(), str(body.get("text", "")).strip()
        if not name or not text:
            return self._send(400, {"ok": False, "error": "Nama dan ulasan diperlukan."})
        with db() as con:
            cur = con.execute("INSERT INTO reviews(name,branch,rating,text) VALUES (?,?,?,?)",
                              (name[:120], str(body.get("branch", ""))[:120], rating, text[:1000]))
        gas_push("ulasan", {"id": cur.lastrowid, "nama": name, "cawangan": str(body.get("branch", "")),
                            "rating": rating, "ulasan": text})
        return self._send(201, {"ok": True, "id": cur.lastrowid,
                                "message": "Terima kasih! Ulasan anda menunggu kelulusan pengurusan."})

    def _mcp(self):
        m = self._body()
        if m is None:
            return self._send(400, {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "parse error"}})
        mid, meth = m.get("id"), m.get("method", "")
        if mid is None:
            return self._send(202)
        if meth == "initialize":
            r = {"protocolVersion": m.get("params", {}).get("protocolVersion", "2025-03-26"),
                 "capabilities": {"tools": {}}, "serverInfo": {"name": "bestari-server", "version": "3.0"}}
        elif meth == "tools/list":
            r = {"tools": [
                {"name": "random_quote", "description": "Kata semangat rawak untuk kanak-kanak",
                 "inputSchema": {"type": "object", "properties": {}}},
                {"name": "random_activity", "description": "Cadangan aktiviti rawak ibu bapa dan anak",
                 "inputSchema": {"type": "object", "properties": {}}},
                {"name": "list_branches", "description": "Senarai cawangan Tadika dan Taska Islam Bestari",
                 "inputSchema": {"type": "object", "properties": {}}},
                {"name": "ask_bestari", "description": "Tanya pembantu Bestari (cawangan, program, pendaftaran, event) — tanpa API luar",
                 "inputSchema": {"type": "object", "properties": {"message": {"type": "string"}}, "required": ["message"]}},
                {"name": "site_grade", "description": "Gred & semakan kesihatan website Bestari",
                 "inputSchema": {"type": "object", "properties": {}}},
            ]}
        elif meth == "tools/call":
            try:
                params = m.get("params", {})
                args = params.get("arguments", {}) or {}
                name = params.get("name", "")
                if name == "ask_bestari":
                    text = chat_reply(str(args.get("message", "")))[0]
                elif name == "site_grade":
                    text = json.dumps(grade_report(), ensure_ascii=False)
                else:
                    d = content()
                    if name == "random_quote":
                        text = random.choice(d["quotes"])
                    elif name == "random_activity":
                        text = random.choice(d["activities"])
                    elif name == "list_branches":
                        text = json.dumps(d["branches"], ensure_ascii=False, indent=1)
                    else:
                        raise ValueError("tool tidak dikenali")
                r = {"content": [{"type": "text", "text": text}]}
            except Exception as e:
                r = {"content": [{"type": "text", "text": str(e)}], "isError": True}
        elif meth == "ping":
            r = {}
        else:
            return self._send(200, {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "method not found"}})
        self._send(200, {"jsonrpc": "2.0", "id": mid, "result": r})


if __name__ == "__main__":
    init_db()
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 6765
    host = os.environ.get("BESTARI_HOST", "127.0.0.1")
    print(f"Laman  : http://localhost:{port}")
    print(f"API    : http://localhost:{port}/api/health  ·  MCP: /mcp")
    print(f"DB     : {DB_PATH}  ·  GAS/Sheets: {'aktif' if GAS_URL else 'pilihan (belum dikonfigurasi)'}")
    if not ADMIN_PASSWORD:
        print("AMARAN : BESTARI_ADMIN_PASSWORD belum ditetapkan — log masuk bootstrap admin dimatikan.")
        print("         Salin .env.example -> .env, atau cipta admin: python3 tools/create_admin.py --email admin@example.com --name Admin")
    ThreadingHTTPServer((host, port), H).serve_forever()
