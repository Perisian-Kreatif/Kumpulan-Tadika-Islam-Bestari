"""Eksport DB (SQLite) -> static-api/*.json untuk Static Repo API.
Jalankan dari root projek: python3 tools/export_static.py
"""
import json, os, sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "bestari.db")
OUT = os.path.join(ROOT, "static-api")

def dump(table, order, columns):
    con = sqlite3.connect(DB); con.row_factory = sqlite3.Row
    try:
        rows = [dict(r) for r in con.execute(f"SELECT {columns} FROM {table} ORDER BY {order}")]
    except sqlite3.Error:
        rows = []
    finally:
        con.close()
    path = os.path.join(OUT, f"{table}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"{table}.json: {len(rows)} rekod")

if __name__ == "__main__":
    dump("events", "event_date, id DESC", "title,event_date,time_text,branch,audience,description")
    dump("bulletins", "pinned DESC, id DESC", "title,body,audience,pinned,created_at")
    dump("jobs", "id DESC", "title,branch,employment_type,description,closing_date")
