"""Database tempatan Bestari (SQLite stdlib).

Satu skema untuk dua tujuan:
  * kandungan laman  — cawangan, program, pendaftaran, ulasan, event, buletin, jawatan
  * akaun & keselamatan — pengguna, sesi, jemputan, audit, log ralat

Production (Cloudflare D1) menggunakan skema yang sama melalui worker/src/index.js.
Kata laluan/hash/token TIDAK PERNAH dihantar ke GAS/Sheets; Sheets hanya cermin laporan.
"""
import json, os, sqlite3

ROOT = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(ROOT, "bestari.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS branches(id TEXT PRIMARY KEY, name TEXT, types TEXT,
    address TEXT, reg TEXT, since INTEGER, phone TEXT);
CREATE TABLE IF NOT EXISTS programs(id TEXT PRIMARY KEY, title TEXT, age TEXT,
    color TEXT, points TEXT);
CREATE TABLE IF NOT EXISTS quotes(id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS activities(id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS dev_reports(id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT,
    title TEXT, body TEXT, priority TEXT DEFAULT 'Sederhana', reporter TEXT, status TEXT DEFAULT 'baru',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS enquiries(id INTEGER PRIMARY KEY AUTOINCREMENT, parent TEXT,
    phone TEXT, age TEXT, branch TEXT, note TEXT, status TEXT DEFAULT 'baru',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT,
    branch TEXT, rating INTEGER, text TEXT, status TEXT DEFAULT 'pending',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS chat_logs(id INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT,
    reply TEXT, intent TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY AUTOINCREMENT, rating TEXT,
    question TEXT, answer TEXT, country TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS error_logs(id INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT,
    source TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS qa_dynamic(id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT,
    keywords TEXT, answer TEXT, category TEXT DEFAULT '', active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS visits(id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT,
    visitor_id TEXT DEFAULT '', ip_hash TEXT DEFAULT '', country TEXT DEFAULT '',
    city TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT,
    event_date TEXT, time_text TEXT, branch TEXT, audience TEXT, description TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS bulletins(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT,
    body TEXT, audience TEXT DEFAULT 'umum', pinned INTEGER DEFAULT 0, template TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT,
    branch TEXT, employment_type TEXT, description TEXT, closing_date TEXT,
    active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);

-- Akaun: daftar sendiri -> menunggu; admin lulus -> aktif.
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL COLLATE NOCASE,
  name TEXT DEFAULT '',
  role TEXT DEFAULT 'ibu_bapa',
  requested_role TEXT DEFAULT 'ibu_bapa',
  status TEXT DEFAULT 'menunggu',
  source TEXT DEFAULT 'daftar',
  password_hash TEXT DEFAULT '', salt TEXT DEFAULT '', iterations INTEGER DEFAULT 100000,
  google_sub TEXT UNIQUE,
  phone TEXT DEFAULT '', avatar TEXT DEFAULT '',
  is_active INTEGER DEFAULT 1,
  must_change INTEGER DEFAULT 0,
  approved_by TEXT DEFAULT '', approved_at TEXT, reject_reason TEXT DEFAULT '',
  last_login_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS invite_tokens(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL,
  consumed_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER, actor_email TEXT DEFAULT 'legacy-admin',
  target_id INTEGER, target_email TEXT DEFAULT '',
  action TEXT NOT NULL, detail TEXT DEFAULT '', country TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
"""


def db():
    con = sqlite3.connect(DB_PATH, timeout=5)
    con.row_factory = sqlite3.Row
    return con


def _ensure_columns(con):
    """Migrasi ringan untuk DB lama — tambah kolum baharu tanpa memadam data."""
    cols = {r[1] for r in con.execute("PRAGMA table_info(users)")}
    for name, ddl in {
        "requested_role": "TEXT DEFAULT 'ibu_bapa'",
        "status": "TEXT DEFAULT 'menunggu'",
        "source": "TEXT DEFAULT 'daftar'",
        "phone": "TEXT DEFAULT ''",
        "avatar": "TEXT DEFAULT ''",
        "is_active": "INTEGER DEFAULT 1",
        "must_change": "INTEGER DEFAULT 0",
        "approved_by": "TEXT DEFAULT ''",
        "approved_at": "TEXT",
        "reject_reason": "TEXT DEFAULT ''",
        "google_sub": "TEXT",
        "last_login_at": "TEXT",
        "updated_at": "TEXT DEFAULT CURRENT_TIMESTAMP",
    }.items():
        if name not in cols:
            con.execute(f"ALTER TABLE users ADD COLUMN {name} {ddl}")
    migrations = {
        "bulletins": {
            "template": "TEXT DEFAULT ''",
        },
        "visits": {
            "visitor_id": "TEXT DEFAULT ''",
            "ip_hash": "TEXT DEFAULT ''",
            "country": "TEXT DEFAULT ''",
            "city": "TEXT DEFAULT ''",
        },
        "chat_logs": {
            "intent": "TEXT DEFAULT ''",
        },
        "feedback": {
            "country": "TEXT DEFAULT ''",
        },
    }
    for table, wanted in migrations.items():
        have = {r[1] for r in con.execute(f"PRAGMA table_info({table})")}
        if not have:
            continue
        for name, ddl in wanted.items():
            if name not in have:
                con.execute(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}")


def init_db():
    seed = json.load(open(os.path.join(ROOT, "data", "branches.json"), encoding="utf-8"))
    with db() as con:
        con.executescript(SCHEMA)
        _ensure_columns(con)
        for b in seed["branches"]:
            con.execute("INSERT OR IGNORE INTO branches VALUES (?,?,?,?,?,?,?)",
                        (b["id"], b["name"], json.dumps(b["types"]), b["address"],
                         b.get("reg", ""), b.get("since", 0), b.get("phone", "")))
        for p in seed["programs"]:
            con.execute("INSERT OR IGNORE INTO programs VALUES (?,?,?,?,?)",
                        (p["id"], p["title"], p["age"], p["color"], json.dumps(p["points"])))
        for t in seed["quotes"]:
            con.execute("INSERT OR IGNORE INTO quotes(text) VALUES (?)", (t,))
        for t in seed["activities"]:
            con.execute("INSERT OR IGNORE INTO activities(text) VALUES (?)", (t,))


def rows(sql, args=()):
    with db() as con:
        return [dict(r) for r in con.execute(sql, args).fetchall()]


def first(sql, args=()):
    with db() as con:
        r = con.execute(sql, args).fetchone()
        return dict(r) if r else None


def audit(actor_id, actor_email, target_id, target_email, action, detail="", country=""):
    with db() as con:
        con.execute(
            "INSERT INTO audit_log(actor_id,actor_email,target_id,target_email,action,detail,country)"
            " VALUES (?,?,?,?,?,?,?)",
            (actor_id, str(actor_email)[:200], target_id, str(target_email)[:200],
             str(action)[:60], str(detail)[:500], str(country)[:20]))


def public_user(u, admin_view=False):
    """Bentuk selamat untuk pelayar — TIADA hash/salt/google_sub/token."""
    if not u:
        return None
    out = {
        "id": u["id"], "email": u["email"], "name": u["name"] or "",
        "role": u["role"], "status": u["status"], "is_active": bool(u["is_active"]),
        "must_change": bool(u["must_change"]), "phone": u.get("phone") or "",
        "avatar": u.get("avatar") or "", "google_linked": bool(u.get("google_sub")),
        "created_at": u.get("created_at") or "", "last_login_at": u.get("last_login_at") or "",
    }
    if admin_view:
        out.update({
            "requested_role": u.get("requested_role") or "", "source": u.get("source") or "",
            "approved_by": u.get("approved_by") or "", "approved_at": u.get("approved_at") or "",
            "reject_reason": u.get("reject_reason") or "",
        })
    return out


def content():
    with db() as con:
        br = [dict(r) for r in con.execute("SELECT * FROM branches ORDER BY since, id")]
        pr = [dict(r) for r in con.execute("SELECT * FROM programs ORDER BY id")]
        qu = [r[0] for r in con.execute("SELECT text FROM quotes ORDER BY id")]
        ac = [r[0] for r in con.execute("SELECT text FROM activities ORDER BY id")]
    for b in br:
        b["types"] = json.loads(b["types"])
    for p in pr:
        p["points"] = json.loads(p["points"])
    return {"branches": br, "programs": pr, "quotes": qu, "activities": ac}
