"""Cermin laporan ke GAS + Google Sheets (satu arah, pilihan).

Deploy gas/MonitorFeedback.gs bawah akaun sekolah, kemudian tetapkan:
  BESTARI_GAS_URL=<URL Web App GAS>  BESTARI_GAS_SECRET=<kunci yang sama>
Tanpa URL, semua fungsi senyap — SQLite tempatan tetap berfungsi.
Tiada fungsi menarik data dari Sheets; sumber kebenaran ialah SQLite/D1.
"""
import json, os, threading, urllib.request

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

