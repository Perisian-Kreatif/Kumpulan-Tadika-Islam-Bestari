"""Pelayan Bestari — HTTP nipis. Logik dipecahkan: db.py, gas.py, chat.py, grade.py, admin_api.py.

Jalankan: python server.py [port] (lalai 6765). Stdlib sahaja.
Modul & endpoint diterangkan dalam README.md.
"""
import json, os, random, sys, time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote

def _load_dotenv():
    """Baca .env (format KEY=VALUE) ke os.environ jika belum ditetapkan."""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
_load_dotenv()

from db import ROOT, DB_PATH, db, rows, content, init_db
from gas import GAS_URL, gas_push
from chat import chat_reply
from grade import grade_report
import admin_api

# Password admin: BESTARI_ADMIN_PASSWORD dalam .env (boleh ditetapkan admin sendiri)
ADMIN_TOKEN = os.environ.get("BESTARI_ADMIN_PASSWORD") or os.environ.get("BESTARI_ADMIN_TOKEN", "bestari-local")
LOGIN_FAILS = {}  # ip -> [timestamp gagal] (had 5 kali / 5 minit, anti brute-force)
STARTED = time.time()
BLOCKED_SUFFIXES = (".py", ".db", ".log", ".pid", ".bat", ".sqlite", ".sqlite3", ".jsonl")
BLOCKED_NAMES = {"server.py", "db.py", "gas.py", "chat.py", "grade.py", "admin_api.py",
                 "push.js", "push.bat", "start-mcp.bat", "start.sh", "stop.sh",
                 "opencode.json", "bestari.db", ".server.pid", ".env", ".env.example"}

TOOLS = [
    {"name": "random_quote", "description": "Kata semangat rawak untuk kanak-kanak", "inputSchema": {"type": "object", "properties": {}}},
    {"name": "random_activity", "description": "Cadangan aktiviti rawak ibu bapa dan anak", "inputSchema": {"type": "object", "properties": {}}},
    {"name": "list_branches", "description": "Senarai cawangan Tadika dan Taska Islam Bestari", "inputSchema": {"type": "object", "properties": {}}},
    {"name": "ask_bestari", "description": "Tanya chatbot Bestari (cawangan, program, pendaftaran, event) — tanpa API luar",
     "inputSchema": {"type": "object", "properties": {"message": {"type": "string", "description": "Soalan dalam Bahasa Melayu"}}, "required": ["message"]}},
    {"name": "site_grade", "description": "Gred & semakan kesihatan website Bestari", "inputSchema": {"type": "object", "properties": {}}},
]

def call(name, msg=""):
    if name == "ask_bestari": return chat_reply(msg)[0]
    if name == "site_grade": return json.dumps(grade_report(), ensure_ascii=False)
    d = content()
    if name == "random_quote": return random.choice(d["quotes"])
    if name == "random_activity": return random.choice(d["activities"])
    if name == "list_branches": return json.dumps(d["branches"], ensure_ascii=False, indent=1)
    raise ValueError("tool tidak dikenali")

class H(SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)

    def end_headers(s):
        s.send_header("X-Content-Type-Options", "nosniff")
        s.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        s.send_header("X-Frame-Options", "DENY")
        s.send_header("Content-Security-Policy",
            "default-src 'self'; style-src 'self' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; "
            "connect-src 'self' https://bestari-chatbot.bestari-perisian-2027.workers.dev http://localhost:8787 https://accounts.google.com; "
            "script-src 'self' https://accounts.google.com; frame-src 'self' https://accounts.google.com; object-src 'none'; "
            "base-uri 'self'; frame-ancestors 'none'")
        p = urlparse(s.path).path
        s.send_header("Cache-Control", "public, max-age=3600" if p.startswith(("/css/", "/js/", "/assets/"))
                      else "no-cache" if p in ("/", "/index.html", "/admin.html") else "no-cache")
        super().end_headers()

    def _send(s, code, obj=None):
        s.send_response(code)
        s.send_header("Access-Control-Allow-Origin", "*")
        s.send_header("Access-Control-Allow-Headers", "*")
        s.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        if obj is not None:
            b = json.dumps(obj, ensure_ascii=False).encode()
            s.send_header("Content-Type", "application/json; charset=utf-8")
            s.send_header("Content-Length", str(len(b)))
            s.end_headers(); s.wfile.write(b)
        else:
            s.send_header("Content-Length", "0"); s.end_headers()

    def _body(s):
        try:
            raw = s.rfile.read(int(s.headers.get("Content-Length", 0)) or 0)
            return json.loads(raw or b"{}")
        except Exception:
            return None

    def _admin_ok(s): return s.headers.get("X-Admin-Token", "") == ADMIN_TOKEN

    def do_OPTIONS(s): s._send(204)

    def do_GET(s):
        u = urlparse(s.path); p = u.path
        if p == "/api/health":
            return s._send(200, {"ok": True, "service": "bestari", "uptime_seconds": int(time.time()-STARTED)})
        if p == "/api/content": return s._send(200, content())
        if p == "/api/branches": return s._send(200, content()["branches"])
        if p == "/api/grade": return s._send(200, grade_report())
        if p == "/api/reviews":
            return s._send(200, rows("SELECT id,name,branch,rating,text,created_at FROM reviews WHERE status='approved' ORDER BY id DESC LIMIT 20"))
        if p == "/api/stats":
            with db() as con:
                total = con.execute("SELECT COUNT(*) FROM visits").fetchone()[0]
                today = con.execute("SELECT COUNT(*) FROM visits WHERE date(created_at)=date('now','localtime')").fetchone()[0]
            return s._send(200, {"visitors_total": total, "visitors_today": today})
        if p == "/api/events":
            return s._send(200, rows("SELECT * FROM events WHERE event_date='' OR event_date>=date('now','localtime') ORDER BY event_date='', event_date, id DESC LIMIT 12"))
        if p == "/api/bulletins":
            aud = parse_qs(u.query).get("audience", [""])[0]
            if aud in ("ibu_bapa", "guru", "umum"):
                return s._send(200, rows("SELECT * FROM bulletins WHERE audience=? ORDER BY pinned DESC, id DESC LIMIT 20", (aud,)))
            return s._send(200, rows("SELECT * FROM bulletins ORDER BY pinned DESC, id DESC LIMIT 20"))
        if p == "/api/jobs":
            return s._send(200, rows("SELECT * FROM jobs WHERE active=1 AND (closing_date='' OR closing_date>=date('now','localtime')) ORDER BY closing_date='', closing_date, id DESC"))
        if p.startswith("/api/admin/"):
            if admin_api.handle_admin(s, p, {}): return
        if p == "/api/random":
            t = parse_qs(u.query).get("type", ["quote"])[0]
            return s._send(200, {"text": call("random_activity" if t == "activity" else "random_quote")})
        if p.startswith(("/gas/", "/partials/")) or os.path.basename(p) in BLOCKED_NAMES or p.lower().endswith(BLOCKED_SUFFIXES):
            return s._send(404, {"error": "not found"})
        if p.endswith(".html") or p == "/":  # suntik shell dikongsi (partials/header|footer|chat.html)
            fp = os.path.normpath(os.path.join(ROOT, "index.html" if p == "/" else unquote(p).lstrip("/")))
            if fp.startswith(ROOT) and os.path.isfile(fp):
                body = open(fp, encoding="utf-8").read()
                for token, fn in (("<!--HEADER-->", "header.html"), ("<!--FOOTER-->", "footer.html"), ("<!--CHAT-->", "chat.html")):
                    if token in body:
                        body = body.replace(token, open(os.path.join(ROOT, "partials", fn), encoding="utf-8").read())
                data = body.encode()
                s.send_response(200)
                s.send_header("Content-Type", "text/html; charset=utf-8")
                s.send_header("Content-Length", str(len(data)))
                s.end_headers(); s.wfile.write(data); return
        full = os.path.normpath(os.path.join(ROOT, unquote(p).lstrip("/"))) if p != "/" else ROOT
        if not full.startswith(ROOT): return s._send(404, {"error": "not found"})
        if os.path.isdir(full) and p != "/" and not os.path.exists(os.path.join(full, "index.html")):
            return s._send(404, {"error": "not found"})
        super().do_GET()

    def do_POST(s):
        p = urlparse(s.path).path
        if p == "/mcp": return s._mcp()
        body = s._body()
        if body is None: return s._send(400, {"error": "JSON tidak sah"})
        if p == "/api/admin/login":
            ip = s.client_address[0]; now = time.time()
            fails = [t for t in LOGIN_FAILS.get(ip, []) if now - t < 300]
            LOGIN_FAILS[ip] = fails
            if len(fails) >= 5:
                return s._send(429, {"ok": False, "error": "Terlalu banyak percubaan log masuk. Cuba lagi dalam 5 minit."})
            ok = bool(ADMIN_TOKEN) and str(body.get("password", "")) == ADMIN_TOKEN
            if ok: LOGIN_FAILS.pop(ip, None)
            else: fails.append(now)
            return s._send(200 if ok else 401, {"ok": ok, "error": None if ok else "password tidak betul"})
        if p.startswith("/api/admin/"):
            if admin_api.handle_admin(s, p, body): return
        if p == "/api/enquiry":
            parent, phone = str(body.get("parent", "")).strip(), str(body.get("phone", "")).strip()
            if not parent or not phone: return s._send(400, {"ok": False, "error": "Nama dan no. telefon diperlukan."})
            with db() as con:
                cur = con.execute("INSERT INTO enquiries(parent,phone,age,branch,note) VALUES (?,?,?,?,?)",
                    (parent[:120], phone[:30], str(body.get("age", ""))[:40],
                     str(body.get("branch", ""))[:120], str(body.get("note", ""))[:1000]))
            gas_push("pendaftaran", {"id": cur.lastrowid, "nama": parent, "telefon": phone,
                                     "umur_anak": str(body.get("age", "")), "cawangan": str(body.get("branch", "")),
                                     "mesej": str(body.get("note", ""))})
            return s._send(201, {"ok": True, "id": cur.lastrowid, "message": "Pertanyaan diterima. Pihak cawangan akan menghubungi anda."})
        if p == "/api/review":
            try: rating = max(1, min(5, int(body.get("rating", 5))))
            except Exception: rating = 5
            name, text = str(body.get("name", "")).strip(), str(body.get("text", "")).strip()
            if not name or not text: return s._send(400, {"ok": False, "error": "Nama dan ulasan diperlukan."})
            with db() as con:
                cur = con.execute("INSERT INTO reviews(name,branch,rating,text) VALUES (?,?,?,?)",
                                  (name[:120], str(body.get("branch", ""))[:120], rating, text[:1000]))
            gas_push("ulasan", {"id": cur.lastrowid, "nama": name, "cawangan": str(body.get("branch", "")),
                                "rating": rating, "ulasan": text})
            return s._send(201, {"ok": True, "id": cur.lastrowid, "message": "Terima kasih! Ulasan anda menunggu kelulusan pengurusan."})
        if p == "/api/chat":
            msg = str(body.get("message", "")).strip()[:500]
            reply, intent, sugg = chat_reply(msg)
            with db() as con:
                con.execute("INSERT INTO chat_logs(message,reply,intent) VALUES (?,?,?)", (msg, reply[:2000], intent))
            if intent == "fallback": gas_push("soalan_baru", {"soalan": msg})
            return s._send(200, {"reply": reply, "intent": intent, "suggestions": sugg})
        if p == "/api/visit":
            ua = s.headers.get("User-Agent", "").lower()
            if not any(b in ua for b in ("bot", "crawler", "spider", "headless", "curl", "wget")):
                with db() as con: con.execute("INSERT INTO visits(path) VALUES (?)", (str(body.get("path", "/"))[:200],))
            return s._send(200, {"ok": True})
        if p == "/api/log":
            with db() as con:
                con.execute("INSERT INTO error_logs(message,source) VALUES (?,?)",
                            (str(body.get("message", ""))[:500], str(body.get("source", ""))[:200]))
            return s._send(200, {"ok": True})
        return s._send(404, {"error": "not found"})

    def _mcp(s):
        m = s._body()
        if m is None: return s._send(400, {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "parse error"}})
        mid, meth = m.get("id"), m.get("method", "")
        if mid is None: return s._send(202)
        if meth == "initialize":
            r = {"protocolVersion": m.get("params", {}).get("protocolVersion", "2025-03-26"),
                 "capabilities": {"tools": {}}, "serverInfo": {"name": "bestari-server", "version": "2.0"}}
        elif meth == "tools/list": r = {"tools": TOOLS}
        elif meth == "tools/call":
            try:
                params = m.get("params", {}); args = params.get("arguments", {}) or {}
                r = {"content": [{"type": "text", "text": call(params.get("name", ""), str(args.get("message", "")))}]}
            except Exception as e:
                r = {"content": [{"type": "text", "text": str(e)}], "isError": True}
        elif meth == "ping": r = {}
        else: return s._send(200, {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "method not found"}})
        s._send(200, {"jsonrpc": "2.0", "id": mid, "result": r})

if __name__ == "__main__":
    init_db()
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 6765
    print(f"Laman: http://localhost:{port}   MCP: http://localhost:{port}/mcp")
    print(f"Pangkalan data: {DB_PATH} | GAS/Sheets: {'aktif' if GAS_URL else 'belum dikonfigurasi (BESTARI_GAS_URL)'}")
    if "BESTARI_ADMIN_TOKEN" not in os.environ:
        print("Token admin lalai tempatan: bestari-local (tetapkan BESTARI_ADMIN_TOKEN untuk production)")
    ThreadingHTTPServer(("0.0.0.0", port), H).serve_forever()
