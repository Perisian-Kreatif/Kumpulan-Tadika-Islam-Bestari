"""Database tempatan Bestari (SQLite stdlib) — cache/relay sebelum GAS/Sheets."""
import json, os, sqlite3

ROOT = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(ROOT, "bestari.db")

def db():
    con = sqlite3.connect(DB_PATH, timeout=5)
    con.row_factory = sqlite3.Row
    return con

def init_db():
    seed = json.load(open(os.path.join(ROOT, "data", "branches.json"), encoding="utf-8"))
    with db() as con:
        con.executescript("""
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
        CREATE TABLE IF NOT EXISTS error_logs(id INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT,
            source TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS qa_dynamic(id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT,
            keywords TEXT, answer TEXT, category TEXT DEFAULT '', active INTEGER DEFAULT 1,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS visits(id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT,
            event_date TEXT, time_text TEXT, branch TEXT, audience TEXT, description TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS bulletins(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT,
            body TEXT, audience TEXT DEFAULT 'umum', pinned INTEGER DEFAULT 0, template TEXT DEFAULT '',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT,
            branch TEXT, employment_type TEXT, description TEXT, closing_date TEXT,
            active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
        """)
        if "template" not in [r[1] for r in con.execute("PRAGMA table_info(bulletins)")]:
            con.execute("ALTER TABLE bulletins ADD COLUMN template TEXT DEFAULT ''")  # migrasi DB sedia ada
        for b in seed["branches"]:
            con.execute("INSERT OR IGNORE INTO branches VALUES (?,?,?,?,?,?,?)",  # seed sekali sahaja; DB ialah sumber selepas itu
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

def content():
    with db() as con:
        br = [dict(r) for r in con.execute("SELECT * FROM branches ORDER BY since, id")]
        pr = [dict(r) for r in con.execute("SELECT * FROM programs ORDER BY id")]
        qu = [r[0] for r in con.execute("SELECT text FROM quotes ORDER BY id")]
        ac = [r[0] for r in con.execute("SELECT text FROM activities ORDER BY id")]
    for b in br: b["types"] = json.loads(b["types"])
    for p in pr: p["points"] = json.loads(p["points"])
    return {"branches": br, "programs": pr, "quotes": qu, "activities": ac}
