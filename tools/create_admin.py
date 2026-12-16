"""Cipta akaun pentadbir pertama (lokal) — selamat, terus aktif.

Contoh:
  python3 tools/create_admin.py --email admin@example.com --name "Pentadbir Bestari"
  python3 tools/create_admin.py --email guru@example.com --name "Guru" --role guru

Jika --password tidak diberi, skrip menjana password sementara dan memaparkannya
SEKALI sahaja. Simpan di tempat selamat dan tukar selepas log masuk pertama.
"""
import argparse, os, secrets, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

# Muat .env supaya tetapan/pangkalan data konsisten dengan server.py
env_path = os.path.join(ROOT, ".env")
if os.path.exists(env_path):
    for line in open(env_path, encoding="utf-8"):
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

from auth_api import EMAIL_RE, ROLES, hash_pw  # noqa: E402
from db import first, init_db  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description="Cipta akaun Bestari (lokal SQLite)")
    ap.add_argument("--email", required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("--role", default="admin", choices=ROLES)
    ap.add_argument("--password", default="")
    args = ap.parse_args()

    email = args.email.strip().lower()
    if not EMAIL_RE.match(email):
        sys.exit("Emel tidak sah.")
    init_db()
    if first("SELECT id FROM users WHERE email=?", (email,)):
        sys.exit("Emel ini sudah wujud. Guna panel admin untuk reset password.")

    password = args.password or ("Bestari-" + secrets.token_hex(4))
    if len(password) < 8:
        sys.exit("Password minimum 8 aksara.")
    h, salt, it = hash_pw(password)
    from db import db
    with db() as con:
        con.execute(
            "INSERT INTO users(email,name,role,requested_role,status,source,password_hash,salt,iterations,approved_by,approved_at)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)",
            (email, args.name.strip()[:120], args.role, args.role, "aktif", "cli", h, salt, it, "cli"))
    print("Akaun dicipta:")
    print(f"  Emel    : {email}")
    print(f"  Peranan : {args.role}")
    if not args.password:
        print(f"  Password: {password}   <-- simpan sekarang, tidak akan dipaparkan lagi")
    print("Buka http://localhost:6765/log-masuk.html untuk log masuk.")


if __name__ == "__main__":
    main()
