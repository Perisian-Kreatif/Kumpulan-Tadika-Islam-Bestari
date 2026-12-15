"""Penyegerakan GAS + Google Sheets (database dinamik production).

Tetapkan env selepas gas/Code.gs dideploy bawah akaun sekolah:
  BESTARI_GAS_URL=<URL Web App GAS>  BESTARI_GAS_SECRET=<kunci sama seperti GAS>
Tanpa URL, semua fungsi senyap — SQLite tempatan kekal berfungsi.
"""
import json, os, threading, urllib.request
from db import db

GAS_URL = os.environ.get("BESTARI_GAS_URL", "")
GAS_SECRET = os.environ.get("BESTARI_GAS_SECRET", "")

def gas_push(kind, payload):
    if not GAS_URL: return False
    body = json.dumps({"kind": kind, "secret": GAS_SECRET, "payload": payload}, ensure_ascii=False).encode()
    def _send():
        try:
            req = urllib.request.Request(GAS_URL, data=body, method="POST",
                                         headers={"Content-Type": "application/json"})
            urllib.request.urlopen(req, timeout=6).read()
        except Exception:
            pass  # sync gagal tidak ganggu pengguna; rekod kekal dalam SQLite
    threading.Thread(target=_send, daemon=True).start()
    return True

def _gas_get(action):
    if not GAS_URL: raise ValueError("BESTARI_GAS_URL belum ditetapkan — deploy gas/Code.gs dahulu.")
    url = GAS_URL + ("&" if "?" in GAS_URL else "?") + f"action={action}"
    if GAS_SECRET: url += f"&secret={GAS_SECRET}"
    return json.loads(urllib.request.urlopen(url, timeout=8).read().decode("utf-8"))

def gas_pull_qa():
    """Soalan dynamic (?action=soalan) -> qa_dynamic."""
    items = _gas_get("soalan").get("soalan", [])
    with db() as con:
        con.execute("DELETE FROM qa_dynamic")
        for it in items:
            con.execute("INSERT INTO qa_dynamic(question,keywords,answer,category,active) VALUES (?,?,?,?,?)",
                        (str(it.get("soalan", ""))[:300], str(it.get("kata_kunci", ""))[:300],
                         str(it.get("jawapan", ""))[:2000], str(it.get("kategori", ""))[:80],
                         1 if str(it.get("aktif", "1")).lower() in ("1", "true", "ya", "yes") else 0))
    return len(items)

def gas_pull_dashboard():
    """Event/Buletin/Jawatan (?action=data) -> SQLite."""
    data = _gas_get("data")
    with db() as con:
        con.execute("DELETE FROM events")
        for e in data.get("events", []):
            con.execute("INSERT INTO events(title,event_date,time_text,branch,audience,description) VALUES (?,?,?,?,?,?)",
                        (str(e.get("tajuk", ""))[:200], str(e.get("tarikh", ""))[:10], str(e.get("masa", ""))[:60],
                         str(e.get("cawangan", ""))[:120], str(e.get("audien", "umum"))[:40], str(e.get("keterangan", ""))[:1000]))
        con.execute("DELETE FROM bulletins")
        for b in data.get("bulletins", []):
            con.execute("INSERT INTO bulletins(title,body,audience,pinned) VALUES (?,?,?,?)",
                        (str(b.get("tajuk", ""))[:200], str(b.get("isi", ""))[:2000],
                         str(b.get("audien", "umum"))[:40], 1 if str(b.get("penting", "0")) in ("1", "true", "ya") else 0))
        con.execute("DELETE FROM jobs")
        for j in data.get("jobs", []):
            con.execute("INSERT INTO jobs(title,branch,employment_type,description,closing_date,active) VALUES (?,?,?,?,?,?)",
                        (str(j.get("jawatan", ""))[:200], str(j.get("cawangan", ""))[:120], str(j.get("jenis", ""))[:80],
                         str(j.get("keterangan", ""))[:2000], str(j.get("tarikh_tutup", ""))[:10],
                         0 if str(j.get("aktif", "1")).lower() in ("0", "false", "tidak") else 1))
    return {k: len(data.get(k, [])) for k in ("events", "bulletins", "jobs")}
