#!/usr/bin/env python3
"""Backup SQLite Bestari (selamat semasa pelayan berjalan).

Contoh:
  python3 tools/backup_db.py                 # backups/bestari-YYYYmmdd-HHMMSS.db
  python3 tools/backup_db.py --keep 30       # simpan 30 salinan terakhir
  python3 tools/backup_db.py --out-dir /media/usb/bestari

Jadual cron harian (2:15 pagi):
  15 2 * * * cd /path/ke/bestari && /usr/bin/python3 tools/backup_db.py --keep 30 >> backups/cron.log 2>&1
"""
import argparse
import glob
import os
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
    ap = argparse.ArgumentParser(description="Backup pangkalan data SQLite Bestari")
    ap.add_argument("--db", default=DEFAULT_DB, help="fail SQLite sumber")
    ap.add_argument("--out-dir", default=DEFAULT_OUT, help="folder simpanan backup")
    ap.add_argument("--keep", type=int, default=14, help="bilangan backup terakhir disimpan (0 = semua)")
    args = ap.parse_args()

    if not os.path.isfile(args.db):
        return fail(f"fail DB tidak dijumpai: {args.db}")
    os.makedirs(args.out_dir, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    dest = os.path.join(args.out_dir, f"bestari-{stamp}.db")
    if os.path.exists(dest):
        dest = os.path.join(args.out_dir, f"bestari-{stamp}-{os.getpid()}.db")

    src = sqlite3.connect(args.db, timeout=15)
    try:
        with sqlite3.connect(dest) as out:
            src.backup(out)
    finally:
        src.close()

    with sqlite3.connect(dest) as chk:
        result = chk.execute("PRAGMA integrity_check").fetchone()[0]
    if result != "ok":
        return fail(f"backup rosak (integrity_check={result}): {dest}")

    size = os.path.getsize(dest) / 1024
    print(f"OK backup: {dest} ({size:.1f} KB)")

    if args.keep > 0:
        files = sorted(glob.glob(os.path.join(args.out_dir, "bestari-*.db")), reverse=True)
        for old in files[args.keep:]:
            try:
                os.remove(old)
                print(f"  dipadam (melebihi --keep {args.keep}): {old}")
            except OSError as err:
                print(f"  gagal padam {old}: {err}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
