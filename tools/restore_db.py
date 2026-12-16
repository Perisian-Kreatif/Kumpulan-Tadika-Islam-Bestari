#!/usr/bin/env python3
"""Pulihkan SQLite Bestari daripada fail backup.

PENTING: hentikan pelayan dahulu — ./stop.sh
  python3 tools/restore_db.py backups/bestari-20261216-021500.db
  python3 tools/restore_db.py backup.db --yes        # tanpa soalan pengesahan

Salinan keselamatan DB semasa dibuat automatik dalam backups/pre-restore-*.db.
Semak selepas pulih:  python3 tools/test_e2e.py --target local
"""
import argparse
import os
import shutil
import sqlite3
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DB = os.path.join(ROOT, "bestari.db")
DEFAULT_OUT = os.path.join(ROOT, "backups")


def fail(text):
    print("RALAT: " + text, file=sys.stderr)
    return 1


def main():
    ap = argparse.ArgumentParser(description="Pulihkan pangkalan data SQLite Bestari")
    ap.add_argument("source", help="fail backup .db")
    ap.add_argument("--db", default=DEFAULT_DB, help="fail SQLite sasaran")
    ap.add_argument("--yes", action="store_true", help="jangan minta pengesahan")
    args = ap.parse_args()

    if not os.path.isfile(args.source):
        return fail(f"fail backup tidak dijumpai: {args.source}")
    try:
        with sqlite3.connect(args.source) as chk:
            result = chk.execute("PRAGMA integrity_check").fetchone()[0]
    except sqlite3.Error as err:
        return fail(f"tidak dapat membuka backup: {err}")
    if result != "ok":
        return fail(f"backup rosak (integrity_check={result})")

    if not args.yes:
        print(f"DB sasaran : {args.db}")
        print(f"Ganti dengan: {args.source}")
        if input("Taip PULIH untuk teruskan: ").strip().upper() != "PULIH":
            print("Dibatalkan.")
            return 0

    os.makedirs(DEFAULT_OUT, exist_ok=True)
    if os.path.exists(args.db):
        safety = os.path.join(DEFAULT_OUT, f"pre-restore-{time.strftime('%Y%m%d-%H%M%S')}.db")
        shutil.copy2(args.db, safety)
        print(f"Salinan keselamatan: {safety}")

    shutil.copy2(args.source, args.db)
    for sidecar in (args.db + "-wal", args.db + "-shm", args.db + "-journal"):
        if os.path.exists(sidecar):
            os.remove(sidecar)
    print(f"OK dipulihkan: {args.db}")
    print("Jalankan ./start.sh kemudian sahkan data dalam panel admin.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
