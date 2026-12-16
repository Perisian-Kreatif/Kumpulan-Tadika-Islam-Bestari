"""API akaun + pentadbir (lokal SQLite) — kontrak SAMA dengan Worker production.

Aliran ringkas:
  daftar sendiri / Google pertama kali  -> status MENUNGGU (belum boleh log masuk)
  admin lulus (boleh betulkan peranan)  -> AKTIF
  admin tolak                           -> DITOLAK (sesi dipadam)
  admin cipta / jemputan               -> AKTIF / JEMPUTAN (pautan 7 hari)

Keselamatan:
  * password: PBKDF2-HMAC-SHA256 100k iterasi + salt rawak (hash/salt hanya di DB)
  * sesi: token rawak 32 bait; DB simpan SHA256(token) sahaja, tamat 7 hari
  * Google: id_token disahkan di pelayan (aud, email_verified, iss)
  * semua kebenaran disemak di pelayan; frontend tidak dipercayai
  * setiap tindakan pentadbir direkod dalam audit_log
"""
import hashlib, hmac, json, os, re, secrets, time, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

from db import audit, db, first, public_user, rows
from gas import gas_push

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
ROLES = ("admin", "guru", "ibu_bapa")
SELF_ROLES = ("guru", "ibu_bapa")
LOGIN_FAILS = {}  # ip -> [timestamp]


def _now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _future(days):
    return (datetime.now(timezone.utc) + timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S")


def hash_pw(password, salt_hex=None, iterations=100000):
    salt = salt_hex or secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), iterations)
    return h.hex(), salt, iterations


def verify_pw(password, user):
    if not user or not user.get("password_hash") or not user.get("salt"):
        return False
    cand, _, _ = hash_pw(password or "", user["salt"], int(user.get("iterations") or 100000))
    return hmac.compare_digest(cand, user["password_hash"])


def sha256_hex(text):
    return hashlib.sha256((text or "").encode()).hexdigest()


def issue_session(user_id):
    token = secrets.token_hex(32)
    with db() as con:
        con.execute("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)",
                    (sha256_hex(token), user_id, _future(7)))
        con.execute("UPDATE users SET last_login_at=?, updated_at=? WHERE id=?",
                    (_now(), _now(), user_id))
    return token


def session_user(h):
    auth = h.headers.get("Authorization", "")
    token = auth[7:].strip() if auth.startswith("Bearer ") else ""
    if not token:
        return None
    u = first("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id "
              "WHERE s.token_hash=? AND s.expires_at>?",
              (sha256_hex(token), _now()))
    if u and u["is_active"] and u["status"] == "aktif":
        return u
    return None


def _rate_limited(ip):
    now = time.time()
    fails = [t for t in LOGIN_FAILS.get(ip, []) if now - t < 300]
    LOGIN_FAILS[ip] = fails
    return len(fails) >= 5, fails


def _fail(ip, fails):
    fails.append(time.time())


def _google_info(credential):
    try:
        url = "https://oauth2.googleapis.com/tokeninfo?id_token=" + urllib.parse.quote(credential)
        with urllib.request.urlopen(url, timeout=10) as r:
            return json.loads(r.read().decode("utf-8"))
    except Exception:
        return None


def _trusted_domain(email):
    domains = [d.strip().lower().lstrip("@") for d in
               os.environ.get("GOOGLE_TRUSTED_DOMAINS", "").split(",") if d.strip()]
    return email.rsplit("@", 1)[-1].lower() in domains if domains and "@" in email else False


def _login_block_reason(u):
    if not u:
        return "emel / password tidak betul"
    if u["status"] == "menunggu":
        return "akaun anda masih menunggu kelulusan admin"
    if u["status"] == "ditolak":
        return "akaun anda ditolak — hubungi admin"
    if u["status"] == "jemputan":
        return "akaun jemputan — sila tetapkan password melalui pautan jemputan"
    if not u["is_active"]:
        return "akaun tidak aktif — hubungi admin"
    return None


def _mirror_user(u, status):
    """Hantar ringkasan sahaja ke Sheets — tiada hash/salt/token."""
    if not u:
        return
    gas_push("pengguna", {
        "nama": u.get("name") or "", "emel": u.get("email") or "",
        "peranan": u.get("role") or "", "status": status,
        "sumber": u.get("source") or "",
    })


def _after_auth(h, user, extra=None):
    token = issue_session(user["id"])
    fresh = first("SELECT * FROM users WHERE id=?", (user["id"],))
    out = {"ok": True, "token": token, "user": public_user(fresh)}
    out.update(extra or {})
    h._send(200, out)


def _send_user(h, user, status=200):
    h._send(status, {"ok": True, "user": public_user(user)})


def _admin_emails():
    return [e.strip().lower() for e in os.environ.get("BESTARI_ADMIN_EMAILS", "").split(",") if e.strip()]


# ============================================================================
# AUTH AWAM + AKAUN SENDIRI
# ============================================================================
def handle_auth(h, p, body):
    if not p.startswith("/api/auth/"):
        return False
    ip = h.client_address[0] if h.client_address else "unknown"

    if p == "/api/auth/register" and h.command == "POST":
        email = str(body.get("email", "")).strip().lower()
        name = str(body.get("name", "")).strip()[:120]
        pw = str(body.get("password", ""))
        role = body.get("role") if body.get("role") in SELF_ROLES else "ibu_bapa"
        if not EMAIL_RE.match(email) or not name:
            h._send(400, {"ok": False, "error": "emel/nama tidak sah"}); return True
        if len(pw) < 8:
            h._send(400, {"ok": False, "error": "password minimum 8 aksara"}); return True
        if first("SELECT id FROM users WHERE email=?", (email,)):
            h._send(400, {"ok": False, "error": "emel telah digunakan"}); return True
        hsh, salt, it = hash_pw(pw)
        with db() as con:
            cur = con.execute(
                "INSERT INTO users(email,name,role,requested_role,status,source,password_hash,salt,iterations)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                (email, name, role, role, "menunggu", "daftar", hsh, salt, it))
            uid = cur.lastrowid
        audit(None, "daftar", uid, email, "register", f"peranan_diminta={role}")
        _mirror_user({"name": name, "email": email, "role": role, "source": "daftar"}, "menunggu")
        h._send(201, {"ok": True, "id": uid, "status": "menunggu",
                      "message": "Pendaftaran diterima. Akaun belum aktif — pihak sekolah akan semak & luluskan."})
        return True

    if p == "/api/auth/accept-invite" and h.command == "POST":
        token = str(body.get("token", "")).strip()
        pw = str(body.get("password", ""))
        name = str(body.get("name", "")).strip()[:120]
        if len(pw) < 8:
            h._send(400, {"ok": False, "error": "password minimum 8 aksara"}); return True
        inv = first("SELECT * FROM invite_tokens WHERE token_hash=? AND consumed_at IS NULL",
                    (sha256_hex(token),))
        if not inv or inv["expires_at"] < _now():
            h._send(400, {"ok": False, "error": "token jemputan tidak sah/telah tamat"}); return True
        u = first("SELECT * FROM users WHERE id=?", (inv["user_id"],))
        if not u or u["status"] != "jemputan":
            h._send(400, {"ok": False, "error": "jemputan tidak lagi sah"}); return True
        hsh, salt, it = hash_pw(pw)
        with db() as con:
            con.execute("UPDATE invite_tokens SET consumed_at=? WHERE token_hash=?",
                        (_now(), sha256_hex(token)))
            con.execute("UPDATE users SET password_hash=?,salt=?,iterations=?,name=COALESCE(NULLIF(?,''),name),"
                        "status='aktif',approved_by='invite',approved_at=?,updated_at=? WHERE id=?",
                        (hsh, salt, it, name, _now(), _now(), u["id"]))
        audit(u["id"], u["email"], u["id"], u["email"], "invite_accept", f"peranan={u['role']}")
        _mirror_user(first("SELECT * FROM users WHERE id=?", (u["id"],)), "aktif")
        _after_auth(h, u)
        return True

    if p == "/api/auth/login" and h.command == "POST":
        limited, fails = _rate_limited("auth:" + ip)
        if limited:
            h._send(429, {"ok": False, "error": "Terlalu banyak percubaan log masuk. Cuba lagi dalam 5 minit."}); return True
        email = str(body.get("email", "")).strip().lower()
        u = first("SELECT * FROM users WHERE email=?", (email,)) if email else None
        reason = _login_block_reason(u)
        if reason is None and not verify_pw(str(body.get("password", "")), u):
            reason = "emel / password tidak betul"
        if reason:
            _fail(ip, fails)
            h._send(401, {"ok": False, "error": reason}); return True
        LOGIN_FAILS.pop("auth:" + ip, None)
        _after_auth(h, u)
        return True

    if p == "/api/auth/google" and h.command == "POST":
        client_id = os.environ.get("GOOGLE_CLIENT_ID_PUBLIC") or os.environ.get("GOOGLE_CLIENT_ID", "")
        if not client_id:
            h._send(503, {"ok": False, "error": "Google Sign-In belum dikonfigurasi (GOOGLE_CLIENT_ID_PUBLIC)."}); return True
        info = _google_info(str(body.get("credential", "")))
        ok = (info and info.get("aud") == client_id
              and str(info.get("email_verified")).lower() == "true"
              and "accounts.google.com" in str(info.get("iss", "")) and info.get("email"))
        if not ok:
            h._send(401, {"ok": False, "error": "token Google tidak sah"}); return True
        email = str(info["email"]).lower()
        sub = str(info.get("sub", ""))
        u = first("SELECT * FROM users WHERE google_sub=?", (sub,)) if sub else None
        if not u:
            u = first("SELECT * FROM users WHERE email=?", (email,))
            if u and sub:
                with db() as con:
                    con.execute("UPDATE users SET google_sub=?, updated_at=? WHERE id=?", (sub, _now(), u["id"]))
                u = first("SELECT * FROM users WHERE id=?", (u["id"],))
        if not u:
            new_role = os.environ.get("GOOGLE_NEW_ROLE", "ibu_bapa")
            new_role = new_role if new_role in SELF_ROLES else "ibu_bapa"
            status = "aktif" if _trusted_domain(email) else "menunggu"
            hsh, salt, it = hash_pw(secrets.token_urlsafe(32))  # password rawak tak diketahui sesiapa
            with db() as con:
                cur = con.execute(
                    "INSERT INTO users(email,name,role,requested_role,status,source,password_hash,salt,iterations,google_sub)"
                    " VALUES (?,?,?,?,?,?,?,?,?,?)",
                    (email, str(info.get("name") or email)[:120], new_role, new_role, status,
                     "google", hsh, salt, it, sub or None))
                uid = cur.lastrowid
            audit(None, "google", uid, email, "google_register", f"status={status} peranan={new_role}")
            _mirror_user({"name": info.get("name") or email, "email": email,
                          "role": new_role, "source": "google"}, status)
            u = first("SELECT * FROM users WHERE id=?", (uid,))
            if status != "aktif":
                h._send(200, {"ok": False, "status": "menunggu",
                              "error": "Akaun Google diterima tetapi masih menunggu kelulusan admin."})
                return True
        reason = _login_block_reason(u)
        if reason:
            h._send(401, {"ok": False, "error": reason}); return True
        _after_auth(h, u)
        return True

    if p == "/api/auth/me" and h.command == "GET":
        u = session_user(h)
        if u:
            h._send(200, {"ok": True, "user": public_user(u)})
        else:
            h._send(401, {"ok": False, "error": "sesi tidak sah"})
        return True

    if p == "/api/auth/logout" and h.command == "POST":
        auth = h.headers.get("Authorization", "")
        token = auth[7:].strip() if auth.startswith("Bearer ") else ""
        if token:
            with db() as con:
                con.execute("DELETE FROM sessions WHERE token_hash=?", (sha256_hex(token),))
        h._send(200, {"ok": True}); return True

    if p == "/api/auth/profile" and h.command == "POST":
        u = session_user(h)
        if not u:
            h._send(401, {"ok": False, "error": "sesi tidak sah"}); return True
        name = str(body.get("name", "")).strip()[:120]
        phone = str(body.get("phone", "")).strip()[:20]
        if not name:
            h._send(400, {"ok": False, "error": "nama diperlukan"}); return True
        if phone and not re.match(r"^[+0-9][0-9\s-]{5,19}$", phone):
            h._send(400, {"ok": False, "error": "no. telefon tidak sah"}); return True
        avatar = u.get("avatar") or ""
        if "avatar" in body:
            a = str(body.get("avatar") or "")
            if a == "":
                avatar = ""
            elif re.match(r"^data:image/(png|jpeg|jpg|webp);base64,", a) and len(a) < 400000:
                avatar = a
            else:
                h._send(400, {"ok": False, "error": "gambar profil tidak sah/terlalu besar"}); return True
        with db() as con:
            con.execute("UPDATE users SET name=?,phone=?,avatar=?,updated_at=? WHERE id=?",
                        (name, phone, avatar, _now(), u["id"]))
        _send_user(h, first("SELECT * FROM users WHERE id=?", (u["id"],)))
        return True

    if p == "/api/auth/change-password" and h.command == "POST":
        u = session_user(h)
        if not u:
            h._send(401, {"ok": False, "error": "sesi tidak sah"}); return True
        new_pw = str(body.get("new_password", ""))
        if len(new_pw) < 8:
            h._send(400, {"ok": False, "error": "password baharu minimum 8 aksara"}); return True
        if not verify_pw(str(body.get("current_password", "")), u):
            h._send(401, {"ok": False, "error": "password semasa tidak betul"}); return True
        hsh, salt, it = hash_pw(new_pw)
        auth = h.headers.get("Authorization", "")
        cur_hash = sha256_hex(auth[7:].strip()) if auth.startswith("Bearer ") else ""
        with db() as con:
            con.execute("UPDATE users SET password_hash=?,salt=?,iterations=?,must_change=0,updated_at=? WHERE id=?",
                        (hsh, salt, it, _now(), u["id"]))
            con.execute("DELETE FROM sessions WHERE user_id=? AND token_hash!=?", (u["id"], cur_hash))
        audit(u["id"], u["email"], u["id"], u["email"], "password_change", "")
        h._send(200, {"ok": True}); return True

    h._send(404, {"error": "not found"})
    return True


# ============================================================================
# PENTADBIR — password bootstrap ATAU sesi akaun peranan admin
# ============================================================================
def admin_actor(h, admin_password):
    """Pulangkan {id,email} jika pemanggil admin; None jika tidak."""
    if admin_password and h.headers.get("X-Admin-Token", "") == admin_password:
        return {"id": None, "email": "bootstrap-admin"}
    u = session_user(h)
    if u and u["role"] == "admin":
        return {"id": u["id"], "email": u["email"]}
    return None


def handle_admin_users(h, p, body, admin_password):
    """Laluan /api/admin/login + pengurusan akaun. Laluan kandungan dikendalikan admin_api.py."""
    if p == "/api/admin/login" and h.command == "POST":
        if not admin_password:
            h._send(503, {"ok": False, "error": "BESTARI_ADMIN_PASSWORD belum ditetapkan di .env (bootstrap admin)."}); return True
        ip = h.client_address[0] if h.client_address else "unknown"
        limited, fails = _rate_limited("admin:" + ip)
        if limited:
            h._send(429, {"ok": False, "error": "Terlalu banyak percubaan. Cuba lagi dalam 5 minit."}); return True
        ok = bool(admin_password) and hmac.compare_digest(str(body.get("password", "")), admin_password)
        if ok:
            LOGIN_FAILS.pop("admin:" + ip, None)
        else:
            _fail(ip, fails)
        h._send(200 if ok else 401, {"ok": ok, "error": None if ok else "password tidak betul"})
        return True

    if not p.startswith("/api/admin/"):
        return False
    if not (p == "/api/admin/audit" or p.startswith("/api/admin/users")):
        return False

    actor = admin_actor(h, admin_password)
    if not actor:
        h._send(401, {"error": "sesi admin tidak sah"}); return True

    if p == "/api/admin/users" and h.command == "GET":
        h._send(200, [public_user(u, True) for u in rows(
            "SELECT * FROM users ORDER BY status, role, email LIMIT 200")])
        return True

    if p == "/api/admin/users" and h.command == "POST":
        email = str(body.get("email", "")).strip().lower()
        name = str(body.get("name", "")).strip()[:120]
        role = body.get("role") if body.get("role") in ROLES else "guru"
        pw = str(body.get("password", ""))
        if not EMAIL_RE.match(email) or not name:
            h._send(400, {"error": "emel/nama tidak sah"}); return True
        if len(pw) < 8:
            h._send(400, {"error": "password minimum 8 aksara"}); return True
        if first("SELECT id FROM users WHERE email=?", (email,)):
            h._send(400, {"error": "emel telah digunakan"}); return True
        hsh, salt, it = hash_pw(pw)
        with db() as con:
            cur = con.execute(
                "INSERT INTO users(email,name,role,requested_role,status,source,password_hash,salt,iterations,approved_by,approved_at)"
                " VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (email, name, role, role, "aktif", "admin", hsh, salt, it, actor["email"], _now()))
            uid = cur.lastrowid
        audit(actor["id"], actor["email"], uid, email, "create_user", f"peranan={role} status=aktif")
        _mirror_user(first("SELECT * FROM users WHERE id=?", (uid,)), "aktif")
        h._send(201, {"ok": True, "id": uid}); return True

    if p == "/api/admin/users/invite" and h.command == "POST":
        email = str(body.get("email", "")).strip().lower()
        name = str(body.get("name", "")).strip()[:120]
        role = body.get("role") if body.get("role") in SELF_ROLES else "ibu_bapa"
        if not EMAIL_RE.match(email) or not name:
            h._send(400, {"error": "emel/nama tidak sah"}); return True
        if first("SELECT id FROM users WHERE email=?", (email,)):
            h._send(400, {"error": "emel telah digunakan"}); return True
        hsh, salt, it = hash_pw(secrets.token_urlsafe(32))
        with db() as con:
            cur = con.execute(
                "INSERT INTO users(email,name,role,requested_role,status,source,password_hash,salt,iterations)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                (email, name, role, role, "jemputan", "jemputan", hsh, salt, it))
            uid = cur.lastrowid
        raw = secrets.token_hex(32)
        with db() as con:
            con.execute("INSERT INTO invite_tokens(token_hash,user_id,expires_at) VALUES (?,?,?)",
                        (sha256_hex(raw), uid, _future(7)))
        audit(actor["id"], actor["email"], uid, email, "invite_create", f"peranan={role} tamat 7 hari")
        _mirror_user({"name": name, "email": email, "role": role, "source": "jemputan"}, "jemputan")
        h._send(201, {"ok": True, "id": uid, "invite_token": raw,
                      "invite_path": f"/daftar.html?invite={raw}"}); return True

    def target(uid):
        return first("SELECT * FROM users WHERE id=?", (int(uid),)) if str(uid).isdigit() else None

    if p == "/api/admin/users/approve" and h.command == "POST":
        u = target(body.get("id"))
        if not u:
            h._send(404, {"error": "pengguna tiada"}); return True
        role = body.get("role") if body.get("role") in ROLES else u["role"] or u["requested_role"]
        with db() as con:
            con.execute("UPDATE users SET status='aktif',role=?,is_active=1,approved_by=?,"
                        "approved_at=?,reject_reason='',updated_at=? WHERE id=?",
                        (role, actor["email"], _now(), _now(), u["id"]))
        audit(actor["id"], actor["email"], u["id"], u["email"], "approve",
              f"peranan_akhir={role} sumber={u['source']}")
        _mirror_user(first("SELECT * FROM users WHERE id=?", (u["id"],)), "aktif")
        h._send(200, {"ok": True}); return True

    if p == "/api/admin/users/reject" and h.command == "POST":
        u = target(body.get("id"))
        if not u:
            h._send(404, {"error": "pengguna tiada"}); return True
        reason = str(body.get("reason", ""))[:200]
        with db() as con:
            con.execute("UPDATE users SET status='ditolak',reject_reason=?,updated_at=? WHERE id=?",
                        (reason, _now(), u["id"]))
            con.execute("DELETE FROM sessions WHERE user_id=?", (u["id"],))
        audit(actor["id"], actor["email"], u["id"], u["email"], "reject", reason)
        _mirror_user(first("SELECT * FROM users WHERE id=?", (u["id"],)), "ditolak")
        h._send(200, {"ok": True}); return True

    if p == "/api/admin/users/status" and h.command == "POST":
        u = target(body.get("id"))
        if not u:
            h._send(404, {"error": "pengguna tiada"}); return True
        active = 0 if body.get("is_active") in (False, 0, "0") else 1
        with db() as con:
            con.execute("UPDATE users SET is_active=?,updated_at=? WHERE id=?", (active, _now(), u["id"]))
            if not active:
                con.execute("DELETE FROM sessions WHERE user_id=?", (u["id"],))
        audit(actor["id"], actor["email"], u["id"], u["email"],
              "activate" if active else "deactivate", "")
        h._send(200, {"ok": True}); return True

    if p == "/api/admin/users/reset" and h.command == "POST":
        u = target(body.get("id"))
        if not u:
            h._send(404, {"error": "pengguna tiada"}); return True
        temp = "Bestari-" + secrets.token_hex(4)
        hsh, salt, it = hash_pw(temp)
        with db() as con:
            con.execute("UPDATE users SET password_hash=?,salt=?,iterations=?,must_change=1,updated_at=? WHERE id=?",
                        (hsh, salt, it, _now(), u["id"]))
            con.execute("DELETE FROM sessions WHERE user_id=?", (u["id"],))
        audit(actor["id"], actor["email"], u["id"], u["email"], "reset_password",
              "password sementara dikeluarkan (must_change=1)")
        h._send(200, {"ok": True, "temp_password": temp}); return True

    if p == "/api/admin/audit" and h.command == "GET":
        h._send(200, rows("SELECT * FROM audit_log ORDER BY id DESC LIMIT 100")); return True

    h._send(404, {"error": "not found"})
    return True
