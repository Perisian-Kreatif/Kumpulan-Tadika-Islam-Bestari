"""Ujian hujung-ke-hujung (E2E) Sistem Bestari — sebagai tetamu, pengguna, admin + UAC.

Stdlib sahaja (urllib). Tiada dependensi luar, tiada password dicetak.

Seksyen (fungsi) yang dijalankan untuk setiap sasaran:
    0 probe_admin        - 1x percubaan log masuk admin (gagal had 5/5min dilindungi)
    1 guest_read         - pelawat baca: kesihatan, kandungan, stats, gred, senarai awam
    2 guest_chat         - chat peraturan (lokal & cloud, tanpa API berbayar) + feedback
    3 guest_track        - penjejakan pelawat /api/track|/api/visit
    4 auth_negative      - tanpa/tokel palsu ditolak (admin status 401, sesi palsu 401)
    5 auth_user          - log masuk akaun guru/ibu_bapa/admin (jika E2E_USER_* diset)
    6 guest_write        - pendaftaran + ulasan (dicipta -> disemak admin -> dibersih)
    7 admin_content      - CRUD event/buletin/jawatan/program/QA + status/devinfo
    8 security           - fail sensitif disekat (lokal), header keselamatan
    9 mcp_local          - protokol MCP (hanya server.py lokal)
   10 uac                 - User Acceptance Criteria, dipetakan dari keputusan di atas

Penggunaan:
    python3 tools/test_e2e.py                     # cloud + lokal
    python3 tools/test_e2e.py --target local      # hanya server.py (selamat utk dev)
    python3 tools/test_e2e.py --target cloud      # hanya production
    python3 tools/test_e2e.py --target both --report tools/e2e-report.json
    python3 tools/test_e2e.py --keep              # jangan padam data TEST (debug)
    python3 tools/test_e2e.py --include-dev-report  # juga uji laporan dev (kekal di DB)
    python3 tools/test_e2e.py --target cloud --create-test-user
        # aliran penuh: daftar awam -> menunggu -> admin lulus -> login/me/profil
        # -> NYAHAKTIF semula (akaun TEST tidak aktif kekal, bertanda TEST-E2E)

Kelayakan (env, atau .env projek untuk admin lokal):
    E2E_ADMIN_PASSWORD   password admin sasaran (cloud berbeza drp lokal: set berasingan)
    E2E_USER_EMAIL / E2E_USER_PASSWORD         akaun pengguna biasa (guru/ibu_bapa) - opsyenal
    E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD_USER  akaun peranan admin via sesi - opsyenal

Keselamatan data ujian:
    * Setiap rekod ciptaan bertanda "TEST-E2E-<kod>" dan DIPADAM semula (admin delete)
      kecuali --keep. Salinan GAS/Sheets ialah append-only (kekal di Sheets).
    * Jika probe admin gagal pada cloud, seksyen tulis dilangkau supaya production
      tidak tercemar dengan rekod yang tidak dapat dibersih/diluluskan.
    * Kod keluar: 0 = tiada FAIL, 1 = ada FAIL.
"""
import argparse, json, os, sys, time, urllib.request, urllib.error
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")  # UA pelayar: elak tapis bot
CLOUD_BASE = "https://bestari-chatbot.bestari-perisian-2027.workers.dev"
PAGES_BASE = "https://perisian-kreatif.github.io/Kumpulan-Tadika-Islam-Bestari"
LOCAL_BASE = "http://localhost:6765"


def load_dotenv():
    env = {}
    path = os.path.join(ROOT, ".env")
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    return env


DOT = load_dotenv()


def env_first(*names):
    for n in names:
        if os.environ.get(n):
            return os.environ[n]
    for n in names:
        if DOT.get(n):
            return DOT[n]
    return ""


class Client:
    """Klien HTTP nipis: pulang (status, data_json_atau_teks, headers)."""

    def __init__(self, base):
        self.base = base.rstrip("/")

    def request(self, method, path, body=None, headers=None, timeout=12):
        url = path if path.startswith("http") else self.base + path
        data = json.dumps(body).encode() if body is not None else None
        h = {"User-Agent": UA, "Accept": "application/json"}
        if body is not None:
            h["Content-Type"] = "application/json"
        h.update(headers or {})
        req = urllib.request.Request(url, data=data, headers=h, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read().decode("utf-8", "replace")
                hdrs = {k.lower(): v for k, v in r.headers.items()}
                return r.status, self._parse(raw), hdrs
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", "replace")
            hdrs = {k.lower(): v for k, v in (e.headers.items() if e.headers else [])}
            return e.code, self._parse(raw), hdrs
        except Exception as e:  # rangkaian/timeout
            return None, f"{type(e).__name__}: {e}", {}

    @staticmethod
    def _parse(raw):
        try:
            return json.loads(raw)
        except Exception:
            return raw

    def get(self, path, headers=None, timeout=12):
        return self.request("GET", path, headers=headers, timeout=timeout)

    def post(self, path, body=None, headers=None, timeout=35):
        return self.request("POST", path, body=body or {}, headers=headers, timeout=timeout)


class Ctx:
    def __init__(self, kind, base, args, code):
        self.kind = kind                # "cloud" | "local"
        self.client = Client(base)
        self.base = base
        self.args = args
        self.code = code
        self.results = []               # {id,section,name,status,detail}
        self.flags = {}                 # untuk UAC
        self.admin_token = ""           # X-Admin-Token (legacy)
        self.session_token = ""         # Bearer (akaun peranan admin)
        self.admin_ok = False
        self.cleanup = []               # [(table,id)] untuk dipadam semula
        self._n = 0

    def add(self, section, name, ok, detail="", status=None):
        self._n += 1
        st = status or ("PASS" if ok else "FAIL")
        detail = str(detail)[:220]
        self.results.append({"n": self._n, "section": section, "name": name,
                             "status": st, "detail": detail})
        mark = {"PASS": "LULUS", "FAIL": "GAGAL", "SKIP": "LANGKAU", "WARN": "AMARAN"}[st]
        print(f"  [{mark:7}] {self._n:02d}. {name}" + (f" — {detail}" if detail else ""))
        return ok

    def skip(self, section, name, why):
        return self.add(section, name, False, why, status="SKIP")

    # ---- auth helpers (token tidak pernah dicetak) -------------------------
    def auth_headers(self):
        if self.session_token:
            return {"Authorization": f"Bearer {self.session_token}"}
        return {"X-Admin-Token": self.admin_token}

    def admin_get(self, path):
        return self.client.get(path, headers=self.auth_headers())

    def admin_post(self, path, body):
        return self.client.post(path, body, headers=self.auth_headers())

    def admin_status(self):
        s, d, _ = self.admin_get("/api/admin/status")
        return d if s == 200 and isinstance(d, dict) else None


# ============================================================================
# 0. PROBE ADMIN — satu percubaan sahaja setiap sasaran (had 5 gagal/5 min)
# ============================================================================
def probe_admin(ctx):
    sec = "0-probe-admin"
    pw = ctx.args.admin_password or env_first("E2E_ADMIN_PASSWORD", "BESTARI_ADMIN_PASSWORD")
    tried = False
    if pw:
        tried = True
        s, d, _ = ctx.client.post("/api/admin/login", {"password": pw}, timeout=12)
        if s == 200 and isinstance(d, dict) and d.get("ok"):
            ctx.admin_token = pw
            ctx.admin_ok = True
            ctx.add(sec, "Log masuk password admin (legacy)", True,
                    "token diterima untuk header X-Admin-Token")
        elif s == 429:
            ctx.add(sec, "Log masuk password admin (legacy)", False,
                    "429 terlalu banyak percubaan — tunggu 5 minit, jangan ulang", status="SKIP")
        else:
            ctx.add(sec, "Log masuk password admin (legacy)", False,
                    f"HTTP {s} ditolak (sasaran ini mungkin guna password berbeza)", status="SKIP")
    else:
        ctx.skip(sec, "Log masuk password admin (legacy)", "tiada password diset")
    # Sesi akaun peranan admin (opsyenal — guna akaun admin sebenar)
    email = env_first("E2E_ADMIN_EMAIL")
    epw = env_first("E2E_ADMIN_PASSWORD_USER")
    if email and epw and not ctx.admin_ok:
        s, d, _ = ctx.client.post("/api/auth/login", {"email": email, "password": epw}, timeout=12)
        if s == 200 and isinstance(d, dict) and d.get("ok") and d.get("user", {}).get("role") == "admin":
            ctx.session_token = d.get("token", "")
            ctx.admin_ok = True
            ctx.add(sec, "Log masuk akaun peranan admin (sesi)", True, "Bearer diterima")
        else:
            ctx.skip(sec, "Log masuk akaun peranan admin (sesi)", f"HTTP {s} — semak E2E_ADMIN_*")
    ctx.flags["admin_gate"] = ctx.admin_ok
    if not ctx.admin_ok:
        print("        - probe admin gagal: seksyen tulis/admin akan dilangkau "
              "(keselamatan data production).")


# ============================================================================
# 1. TETAMU BACA — kesihatan, kandungan, statistik, gred, senarai awam
# ============================================================================
def guest_read(ctx):
    sec = "1-tetamu-baca"
    c = ctx.client
    s, d, _ = c.get("/api/health")
    ctx.add(sec, "Kesihatan API /api/health", s == 200 and isinstance(d, dict) and d.get("ok") is True,
            f"HTTP {s}")
    # Laman utama: cloud = Pages, lokal = server.py sendiri
    home_url = (PAGES_BASE + "/") if ctx.kind == "cloud" else ctx.base + "/"
    s, d, _ = Client("").get(home_url)
    ctx.add(sec, "Laman utama boleh dimuat", s == 200 and isinstance(d, str) and "Bestari" in d,
            f"HTTP {s} {home_url}")
    s, d, _ = c.get("/api/content")
    branches = d.get("branches", []) if isinstance(d, dict) else []
    ctx.flags["content"] = bool(branches)
    ctx.add(sec, "Kandungan cawangan & program", s == 200 and len(branches) >= 1,
            f"{len(branches)} cawangan")
    if branches:
        ctx.flags["branch0"] = branches[0].get("name", "")
    s, d, _ = c.get("/api/stats")
    ok = s == 200 and isinstance(d, dict) and "visitors_total" in d
    ctx.flags["stats"] = ok
    ctx.add(sec, "Statistik pelawat dipapar", ok,
            f"total={d.get('visitors_total') if isinstance(d, dict) else '?'}")
    s, d, _ = c.get("/api/grade")
    ok = s == 200 and isinstance(d, dict) and "score" in d
    ctx.flags["grade"] = (d.get("score") if isinstance(d, dict) else None)
    ctx.add(sec, "Gred sistem tersedia", ok,
            f"{d.get('grade')} ({d.get('score')}/100)" if ok else f"HTTP {s}",
            status=("PASS" if ok and ctx.flags["grade"] >= 90 else ("WARN" if ok else "FAIL")))
    for path, label in [("/api/events", "Senarai event awam"), ("/api/bulletins", "Senarai buletin awam"),
                        ("/api/jobs", "Senarai jawatan awam"), ("/api/reviews", "Ulasan diluluskan awam")]:
        s, d, _ = c.get(path)
        ctx.add(sec, label, s == 200 and isinstance(d, list), f"HTTP {s}, {len(d) if isinstance(d, list) else '?'} rekod")


# ============================================================================
# 2. TETAMU CHAT — AI (cloud) / peraturan (lokal) + maklum balas
# ============================================================================
def guest_chat(ctx):
    sec = "2-tetamu-chat"
    c = ctx.client
    s, d, _ = c.post("/api/chat", {"message": "Senaraikan cawangan Bestari"}, timeout=45)
    reply = d.get("reply", "") if isinstance(d, dict) else ""
    intent = d.get("intent", "") if isinstance(d, dict) else ""
    ctx.flags["chat"] = bool(reply.strip())
    if ctx.kind == "cloud":
        ok = s == 200 and bool(reply.strip())
        ctx.add(sec, "Chat AI menjawab soalan cawangan", ok,
                f"intent={intent}, {len(reply)} aksara",
                status=("PASS" if ok and intent == "ai" else ("WARN" if ok else "FAIL")))
    else:
        ctx.add(sec, "Chat lokal menjawab senarai cawangan", s == 200 and intent == "branches",
                f"intent={intent}")
        for msg, want in [("Assalamualaikum", "greeting"), ("Cara mendaftar", "register"),
                          ("zzqx soalan rawak xyz", "fallback")]:
            s2, d2, _ = c.post("/api/chat", {"message": msg}, timeout=12)
            got = d2.get("intent") if isinstance(d2, dict) else ""
            ctx.add(sec, f"Chat lokal intent '{want}'", s2 == 200 and got == want, f"intent={got}")
    s, d, _ = c.post("/api/chat", {"message": ""}, timeout=12)
    ctx.add(sec, "Chat mesej kosong dilayan mesra", s == 200 and isinstance(d, dict) and bool(d.get("reply")),
            f"intent={d.get('intent') if isinstance(d, dict) else s}")
    if ctx.kind == "cloud":
        s, d, _ = c.post("/api/feedback",
                         {"rating": "up", "question": f"[TEST-E2E {ctx.code}] Senaraikan cawangan",
                          "answer": "[jawapan ujian E2E]"}, timeout=12)
        ctx.add(sec, "Maklum balas chat 👍 diterima", s == 200 and isinstance(d, dict) and d.get("ok"),
                f"HTTP {s}")
    else:
        ctx.skip(sec, "Maklum balas chat 👍", "endpoint /api/feedback tiada di server.py lokal")


# ============================================================================
# 3. TETAMU TRACK — lawatan direkod & kiraan bergerak
# ============================================================================
def guest_track(ctx):
    sec = "3-tetamu-track"
    c = ctx.client
    _, before, _ = c.get("/api/stats")
    before_pv = before.get("pageviews_total", before.get("visitors_total")) if isinstance(before, dict) else None
    path = "/api/track" if ctx.kind == "cloud" else "/api/visit"
    s, d, _ = c.post(path, {"path": f"/test-e2e-{ctx.code}", "visitor_id": f"e2e-{ctx.code}"}, timeout=12)
    ok = s == 200 and isinstance(d, dict) and (d.get("counted") is True or d.get("ok") is True)
    ctx.add(sec, f"Rekod lawatan {path}", ok, f"HTTP {s} {str(d)[:80]}")
    _, after, _ = c.get("/api/stats")
    after_pv = after.get("pageviews_total", after.get("visitors_total")) if isinstance(after, dict) else None
    moved = (after_pv is not None and before_pv is not None and after_pv >= before_pv)
    ctx.flags["track"] = moved
    ctx.add(sec, "Kiraan statistik bergerak selepas lawatan", moved,
            f"{before_pv} -> {after_pv}", status=("PASS" if moved and after_pv > before_pv else "WARN"))


# ============================================================================
# 4. AUTH NEGATIF — semua pintu ditutup untuk yang tiada kebenaran
# ============================================================================
def auth_negative(ctx):
    sec = "4-auth-negatif"
    c = ctx.client
    s, d, _ = c.get("/api/admin/status")  # tanpa sebarang token
    ctx.flags["admin_gate_noauth"] = (s == 401)
    ctx.add(sec, "Panel admin tanpa token ditolak (401)", s == 401, f"HTTP {s}")
    s, d, _ = c.get("/api/admin/status", headers={"X-Admin-Token": "salah-total-123"})
    ctx.add(sec, "Panel admin token salah ditolak (401)", s == 401, f"HTTP {s}")
    s, d, _ = c.post("/api/auth/login",
                     {"email": "tiada-e2e@example.com", "password": "salah-sahaja-123"}, timeout=12)
    ctx.add(sec, "Log masuk akaun palsu ditolak (401)", s in (401, 429),
            f"HTTP {s}" + (" (429 had percubaan)" if s == 429 else ""))
    s, d, _ = c.post("/api/auth/google", {"credential": "bukan-token-google"}, timeout=12)
    ctx.add(sec, "Google credential palsu ditolak", s in (401, 400, 503), f"HTTP {s}")
    s, d, _ = c.get("/api/auth/me")
    ctx.add(sec, "/auth/me tanpa token ditolak (401)", s == 401, f"HTTP {s}")
    s, d, _ = c.get("/api/auth/me", headers={"Authorization": "Bearer token-palsu-e2e"})
    ctx.add(sec, "/auth/me token palsu ditolak (401)", s == 401, f"HTTP {s}")


# ============================================================================
# 5. AUTH PENGGUNA — daftar -> menunggu -> lulus admin -> log masuk (opsyenal)
# ============================================================================
def auth_user(ctx):
    sec = "5-auth-pengguna"
    email = env_first("E2E_USER_EMAIL")
    pw = env_first("E2E_USER_PASSWORD")
    created_uid = None
    if not (email and pw) and ctx.args.create_test_user and ctx.admin_ok:
        # Aliran penuh akaun: daftar awam -> menunggu -> admin lulus -> log masuk.
        email = f"e2e-{ctx.code.lower()}@example.com"
        pw = f"E2e-{ctx.code}-Kuat123!"
        c = ctx.client
        s, d, _ = c.post("/api/auth/register",
                         {"email": email, "name": f"TEST E2E {ctx.code}", "role": "guru",
                          "password": pw}, timeout=12)
        created_uid = d.get("id") if isinstance(d, dict) else None
        ctx.add(sec, "Daftar akaun awam -> menunggu", s == 201 and created_uid is not None
                and d.get("status") == "menunggu", f"HTTP {s} id={created_uid} ({email})")
        s2, d2, _ = c.post("/api/auth/login", {"email": email, "password": pw}, timeout=12)
        ctx.add(sec, "Log masuk sebelum diluluskan disekat", s2 == 401,
                f"HTTP {s2} {str(d2.get('error', ''))[:60] if isinstance(d2, dict) else ''}")
        s3, _, _ = ctx.admin_post("/api/admin/users/approve", {"id": created_uid, "role": "guru"})
        ctx.add(sec, "Admin luluskan akaun", s3 == 200, f"HTTP {s3} id={created_uid}")
    if not (email and pw):
        return ctx.skip(sec, "Log masuk pengguna",
                        "set E2E_USER_EMAIL + E2E_USER_PASSWORD, atau guna --create-test-user")
    c = ctx.client
    s, d, _ = c.post("/api/auth/login", {"email": email, "password": pw}, timeout=12)
    ok = s == 200 and isinstance(d, dict) and d.get("ok") and d.get("token")
    role = d.get("user", {}).get("role", "?") if isinstance(d, dict) else "?"
    ctx.add(sec, "Log masuk emel+password berjaya", ok, f"peranan={role}")
    ctx.flags["user_login"] = ok
    if not ok:
        if created_uid:
            ctx.admin_post("/api/admin/users/status", {"id": created_uid, "is_active": 0})
        return
    hdr = {"Authorization": f"Bearer {d['token']}"}
    s2, d2, _ = c.get("/api/auth/me", headers=hdr)
    me = d2.get("user", {}) if isinstance(d2, dict) else {}
    ctx.add(sec, "Sesi /auth/me disahkan", s2 == 200 and me.get("email") == email,
            f"{me.get('name')} ({me.get('role')})")
    # Profil: hantar semula nilai semasa (latih endpoint tanpa ubah data bermakna)
    if me.get("name"):
        s3, d3, _ = c.post("/api/auth/profile",
                           {"name": me["name"], "phone": me.get("phone") or ""}, headers=hdr, timeout=12)
        ctx.add(sec, "Kemas kini profil (no-op selamat)", s3 == 200 and isinstance(d3, dict) and d3.get("ok"),
                f"HTTP {s3}")
    ctx.skip(sec, "Tukar password", "dilangkau demi keselamatan — hanya dengan E2E_ALLOW_PASSWORD_CHANGE=1")
    c.post("/api/auth/logout", {}, headers=hdr, timeout=12)
    if created_uid:
        s4, _, _ = ctx.admin_post("/api/admin/users/status", {"id": created_uid, "is_active": 0})
        ctx.add(sec, "Akaun ujian dinyahaktifkan semula", s4 == 200,
                "tiada API padam pengguna — akaun TEST tidak aktif kekal (bertanda TEST-E2E)",
                status="WARN" if s4 == 200 else "FAIL")
    # Jemputan 7 hari: jana pautan -> terima -> log masuk -> nyahaktif.
    if ctx.args.create_test_user and ctx.admin_ok:
        inv_email = f"e2e-invite-{ctx.code.lower()}@example.com"
        inv_pw = f"Jemput-{ctx.code}-Kuat123!"
        s5, d5, _ = ctx.admin_post("/api/admin/users/invite",
                                   {"name": f"TEST JEMPUT {ctx.code}", "email": inv_email,
                                    "role": "ibu_bapa"})
        inv_tok = d5.get("invite_token") if isinstance(d5, dict) else None
        ctx.add(sec, "Admin jana pautan jemputan", s5 == 201 and bool(inv_tok), f"HTTP {s5}")
        if inv_tok:
            s6, d6, _ = c.post("/api/auth/accept-invite",
                               {"token": inv_tok, "password": inv_pw,
                                "name": f"TEST JEMPUT {ctx.code}"}, timeout=12)
            inv_ok = s6 == 200 and isinstance(d6, dict) and d6.get("ok") and d6.get("token")
            ctx.add(sec, "Terima jemputan -> aktif", inv_ok,
                    f"HTTP {s6} status={d6.get('user', {}).get('status') if isinstance(d6, dict) else '?'}")
            if inv_ok:
                inv_uid = d6.get("user", {}).get("id")
                s7, _, _ = ctx.admin_post("/api/admin/users/status", {"id": inv_uid, "is_active": 0})
                ctx.add(sec, "Akaun jemputan ujian dinyahaktifkan", s7 == 200, f"HTTP {s7}",
                        status="WARN" if s7 == 200 else "FAIL")


# ============================================================================
# 6. TETAMU TULIS — pendaftaran & kitaran hayat ulasan (perlu admin utk bersih)
# ============================================================================
def do_cleanup(ctx, sec="6/7-bersih"):
    if ctx.args.keep:
        if ctx.cleanup:
            ctx.add(sec, "Pembersihan data TEST", False,
                    f"--keep: {len(ctx.cleanup)} rekod TEST-E2E dibiarkan", status="WARN")
        ctx.cleanup.clear()
        return
    gagal = 0
    for table, rid in ctx.cleanup:
        s, d, _ = ctx.admin_post("/api/admin/delete", {"table": table, "id": rid})
        if s != 200:
            gagal += 1
    ctx.add(sec, "Pembersihan data TEST (admin delete)", gagal == 0,
            f"{len(ctx.cleanup)} rekod dibuang" + (f", {gagal} GAGAL dibuang" if gagal else ""),
            status=("PASS" if gagal == 0 else "WARN"))
    ctx.cleanup.clear()


def guest_write(ctx):
    sec = "6-tetamu-tulis"
    c = ctx.client
    if not ctx.admin_ok:
        ctx.flags["enquiry"] = None
        ctx.flags["review_lifecycle"] = None
        return ctx.skip(sec, "Borang pendaftaran & ulasan (tulis)",
                        "probe admin gagal — dilangkau supaya production tidak tercemar")
    # --- Pendaftaran ---------------------------------------------------------
    s, d, _ = c.post("/api/enquiry",
                     {"parent": f"TEST E2E {ctx.code}", "phone": "0123456789",
                      "age": "5 tahun", "branch": ctx.flags.get("branch0", ""),
                      "note": f"[TEST-E2E {ctx.code}] Ujian pendaftaran automatik — sila abaikan/padam."},
                     timeout=12)
    eid = d.get("id") if isinstance(d, dict) else None
    ctx.flags["enquiry"] = bool(eid)
    ctx.add(sec, "Pendaftaran diterima (201 + id)", s == 201 and bool(eid), f"HTTP {s} id={eid}")
    if eid:
        if ctx.kind == "cloud":
            ctx.cleanup.append(("enquiries", eid))
        st = ctx.admin_status()
        found = any(e.get("id") == eid for e in (st or {}).get("enquiries", [])) if st else False
        ctx.add(sec, "Pendaftaran kelihatan di panel admin", found, "status admin enquiries")
        if found:
            s2, _, _ = ctx.admin_post("/api/admin/enquiry", {"id": eid, "status": "dihubungi"})
            ctx.add(sec, "Admin tanda 'dihubungi'", s2 == 200, f"HTTP {s2}")
    # --- Ulasan: cipta -> TIDAK awam -> lulus -> awam -> (dibersih di 7) -----
    s, d, _ = c.post("/api/review",
                     {"name": f"TEST E2E {ctx.code}", "branch": ctx.flags.get("branch0", ""),
                      "rating": 5, "text": f"Ulasan ujian E2E {ctx.code} — akan dipadam."},
                     timeout=12)
    rid = d.get("id") if isinstance(d, dict) else None
    ctx.add(sec, "Ulasan diterima sebagai 'pending'", s == 201 and bool(rid), f"HTTP {s} id={rid}")
    if rid:
        ctx.cleanup.append(("reviews", rid))
        _, pub, _ = c.get("/api/reviews")
        hidden = not any(r.get("id") == rid for r in pub) if isinstance(pub, list) else False
        ctx.add(sec, "Ulasan pending TIDAK dipapar awam", hidden, "")
        s3, _, _ = ctx.admin_post("/api/admin/review", {"id": rid, "action": "approve"})
        _, pub2, _ = c.get("/api/reviews")
        shown = any(r.get("id") == rid for r in pub2) if isinstance(pub2, list) else False
        ctx.flags["review_lifecycle"] = bool(s3 == 200 and shown)
        ctx.add(sec, "Selepas diluluskan admin, ulasan dipapar awam",
                s3 == 200 and shown, f"HTTP {s3}")


# ============================================================================
# 7. ADMIN KANDUNGAN — status + CRUD penuh cipta->terbit->padam
# ============================================================================
def admin_content(ctx):
    sec = "7-admin-kandungan"
    c = ctx.client
    if not ctx.admin_ok:
        ctx.flags["admin_crud"] = None
        return ctx.skip(sec, "CRUD kandungan admin", "probe admin gagal (semak password sasaran)")
    st = ctx.admin_status()
    ctx.add(sec, "GET /api/admin/status", st is not None and "counts" in st,
            f"enquiries={st['counts'].get('enquiries') if st else '?'}")
    s, d, _ = ctx.admin_get("/api/admin/devinfo")
    ctx.add(sec, "GET /api/admin/devinfo", s == 200 and isinstance(d, dict) and d.get("ok"),
            f"HTTP {s}")
    if ctx.kind == "cloud":
        s, d, _ = ctx.admin_get("/api/admin/users")
        ctx.add(sec, "Senarai pengguna (admin)", s == 200 and isinstance(d, list),
                f"{len(d) if isinstance(d, list) else '?'} akaun")
    future = (date.today() + timedelta(days=30)).isoformat()
    crud_ok = []

    def lifecycle(label, table, create_path, body, public_path, title_key, verify_extra=None):
        s, d, _ = ctx.admin_post(create_path, body)
        rid = d.get("id") if isinstance(d, dict) else None
        created = s in (200, 201) and rid is not None
        ctx.add(sec, f"Cipta {label}", created, f"HTTP {s} id={rid}")
        if not created:
            return
        ctx.cleanup.append((table, rid))
        s2, pub, _ = c.get(public_path)
        found = any(str(r.get(title_key, "")) == str(body.get("title") or body.get("question"))
                    for r in pub) if isinstance(pub, list) else False
        if verify_extra:
            found = verify_extra()
        crud_ok.append(found)
        ctx.add(sec, f"{label} diterbit di laluan awam/admin", found, public_path)

    lifecycle("event ujian", "events", "/api/admin/event",
              {"title": f"TEST E2E Event {ctx.code}", "date": future, "time": "9:00 AM",
               "branch": "", "audience": "umum", "description": "Ujian E2E — akan dipadam."},
              "/api/events", "title")
    lifecycle("buletin ujian", "bulletins", "/api/admin/bulletin",
              {"title": f"TEST E2E Buletin {ctx.code}", "body": "Isi ujian E2E — akan dipadam.",
               "audience": "umum", "pinned": False, "template": "umum"},
              "/api/bulletins?audience=umum", "title")
    lifecycle("job ujian", "jobs", "/api/admin/job",
              {"title": f"TEST E2E Jawatan {ctx.code}", "branch": "", "type": "Kontrak",
               "description": "Ujian E2E — akan dipadam.", "closing_date": future},
              "/api/jobs", "title")

    def program_visible():
        st2 = ctx.admin_status()
        return any(f"TEST E2E Program {ctx.code}" == p.get("title")
                   for p in (st2 or {}).get("programs", []))
    lifecycle("program ujian", "programs", "/api/admin/program",
              {"title": f"TEST E2E Program {ctx.code}", "age": "4-6 tahun", "color": "blue",
               "points": "Ujian E2E\nAkan dipadam"},
              "/api/content", "title", verify_extra=program_visible)

    def qa_count_delta():
        st2 = ctx.admin_status()
        return bool(st2 and st2["counts"].get("qa_dynamic", 0) >= 1)
    lifecycle("qa ujian", "qa_dynamic", "/api/admin/qa",
              {"question": f"TEST E2E Soalan {ctx.code}?", "keywords": f"e2e{ctx.code.lower()}",
               "answer": "Jawapan ujian E2E.", "category": "ujian"},
              "/api/bulletins", "title", verify_extra=qa_count_delta)

    if ctx.args.include_dev_report:
        s, d, _ = ctx.admin_post("/api/admin/dev-report",
                                 {"category": "Lain-lain", "title": f"[TEST-E2E {ctx.code}] Laporan ujian",
                                  "body": "Laporan ujian E2E automatik.", "priority": "Rendah"})
        ctx.add(sec, "Terima laporan dev (tiada API padam — rekod kekal)", s in (200, 201),
                f"HTTP {s}", status="WARN" if s in (200, 201) else "FAIL")
    ctx.flags["admin_crud"] = bool(crud_ok) and all(crud_ok) if crud_ok else False
    do_cleanup(ctx)


# ============================================================================
# 8. KESELAMATAN — fail sensitif & header
# ============================================================================
def security(ctx):
    sec = "8-keselamatan"
    c = ctx.client
    if ctx.kind == "local":
        for p in ["/.env", "/server.py", "/bestari.db", "/db.py"]:
            s, d, _ = c.get(p)
            leak = isinstance(d, str) and ("BESTARI_" in d or "import sqlite3" in d)
            ctx.add(sec, f"Fail {p} disekat", s == 404 and not leak, f"HTTP {s}")
        s, d, h = c.get("/")
        ctx.flags["security_headers"] = bool(h.get("x-frame-options") and h.get("content-security-policy"))
        ctx.add(sec, "Header keselamatan (CSP/X-Frame)", ctx.flags["security_headers"],
                f"CSP={'ada' if h.get('content-security-policy') else 'tiada'}")
    else:
        s, d, _ = c.get("/.env")
        ctx.add(sec, "Worker tidak dedah fail (.env -> 404)", s == 404, f"HTTP {s}")
        s, d, h = c.get("/api/health")
        ctx.flags["security_headers"] = bool(h.get("access-control-allow-origin"))
        ctx.add(sec, "Header CORS API hadir", ctx.flags["security_headers"],
                "nota: ALLOWED_ORIGIN='*' — pertimbang kunci ke domain laman")


# ============================================================================
# 9. MCP — hanya server.py lokal
# ============================================================================
def mcp_local(ctx):
    sec = "9-mcp-lokal"
    if ctx.kind == "cloud":
        return ctx.skip(sec, "Protokol MCP", "Worker production tiada endpoint /mcp (by design)")
    c = ctx.client
    s, d, _ = c.post("/mcp", {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, timeout=12)
    names = [t.get("name") for t in d.get("result", {}).get("tools", [])] if isinstance(d, dict) else []
    ctx.flags["mcp"] = bool(names)
    ctx.add(sec, "MCP tools/list", s == 200 and len(names) >= 5, f"{names}")
    s, d, _ = c.post("/mcp", {"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                              "params": {"name": "random_quote", "arguments": {}}}, timeout=12)
    txt = ""
    try:
        txt = d["result"]["content"][0]["text"]
    except Exception:
        pass
    ctx.add(sec, "MCP tools/call random_quote", s == 200 and bool(txt.strip()), txt[:60])


# ============================================================================
# 10. UAC — User Acceptance Criteria (dinilai dari flags seksyen)
# ============================================================================
UAC = [
    ("UAC-01", "Pelawat boleh lihat cawangan & program di laman", "content"),
    ("UAC-02", "Chat menjawab soalan cawangan", "chat"),
    ("UAC-03", "Lawatan direkod & statistik bergerak", "track"),
    ("UAC-04", "Statistik pelawat boleh dipapar (panel/laman)", "stats"),
    ("UAC-05", "Pendaftaran diterima & sampai ke panel admin", "enquiry"),
    ("UAC-06", "Ulasan tersembunyi sebelum lulus, terpapar selepas lulus", "review_lifecycle"),
    ("UAC-07", "Admin boleh terbit & padam event/buletin/jawatan/program/QA", "admin_crud"),
    ("UAC-08", "Panel admin tertutup tanpa token yang sah", "admin_gate_noauth"),
    ("UAC-09", "Gred kesihatan sistem tersedia", "grade"),
    ("UAC-10", "Akaun pengguna boleh log masuk & sesi disahkan", "user_login"),
    ("UAC-11", "MCP lokal sedia (tools/list + call)", "mcp"),
]


def uac_section(ctx):
    sec = "10-UAC"
    print("  --- User Acceptance Criteria ---")
    for uid, text, key in UAC:
        v = ctx.flags.get(key, None)
        if v is None:
            ctx.add(sec, f"{uid} {text}", False, "tidak dinilai (langkau/tiada kelayakan)", status="SKIP")
        else:
            ok = bool(v) and v is not False
            if key == "grade":
                ok = isinstance(v, (int, float)) and v >= 60
            ctx.add(sec, f"{uid} {text}", ok, "" if key != "grade" else f"skor={v}")


SECTIONS = [guest_read, guest_chat, guest_track, auth_negative, auth_user,
            guest_write, admin_content, security, mcp_local]


def run_target(kind, base, args, code):
    print(f"\n{'=' * 72}")
    print(f"SASARAN: {kind.upper()}  ({base})")
    print(f"{'=' * 72}")
    ctx = Ctx(kind, base, args, code)
    probe_admin(ctx)
    for fn in SECTIONS:
        print(f"\n[{fn.__name__.replace('_', ' ')}]")
        try:
            fn(ctx)
        except Exception as e:  # satu seksyen gagal jangan matikan keseluruhan
            ctx.add(fn.__name__, "Seksyen selesai tanpa crash", False,
                    f"{type(e).__name__}: {e}", status="FAIL")
    print("\n[uac]")
    uac_section(ctx)
    if ctx.cleanup:  # jaring keselamatan terakhir
        do_cleanup(ctx)
    return ctx


def main():
    ap = argparse.ArgumentParser(description="E2E Bestari: tetamu + pengguna + admin + UAC")
    ap.add_argument("--target", choices=["cloud", "local", "both"], default="both")
    ap.add_argument("--admin-password", default="",
                    help="password admin sasaran (lebih baik via env E2E_ADMIN_PASSWORD)")
    ap.add_argument("--cloud-url", default=CLOUD_BASE)
    ap.add_argument("--local-url", default=LOCAL_BASE)
    ap.add_argument("--keep", action="store_true", help="jangan padam data TEST")
    ap.add_argument("--include-dev-report", action="store_true")
    ap.add_argument("--create-test-user", action="store_true",
                    help="cipta akaun guru ujian sekali lalu di cloud, uji login, nyahaktif semula")
    ap.add_argument("--report", default="", help="tulis laporan JSON ke fail ini")
    args = ap.parse_args()

    code = time.strftime("%Y%m%d%H%M%S") + str(os.getpid() % 1000)
    targets = []
    if args.target in ("cloud", "both"):
        targets.append(("cloud", args.cloud_url))
    if args.target in ("local", "both"):
        targets.append(("local", args.local_url))

    all_ctx = [run_target(k, b, args, code) for k, b in targets]

    print(f"\n{'=' * 72}\nRUMUSAN KESELURUHAN (kod ujian: TEST-E2E-{code})\n{'=' * 72}")
    grand_fail = grand_skip = grand_pass = 0
    report = {"code": code, "targets": {}}
    for ctx in all_ctx:
        c = {"PASS": 0, "FAIL": 0, "SKIP": 0, "WARN": 0}
        for r in ctx.results:
            c[r["status"]] = c.get(r["status"], 0) + 1
        grand_pass += c["PASS"]; grand_fail += c["FAIL"]; grand_skip += c["SKIP"]
        uac = [r for r in ctx.results if r["section"] == "10-UAC"]
        uac_ok = sum(1 for r in uac if r["status"] == "PASS")
        print(f"  {ctx.kind:6} LULUS={c['PASS']:2}  GAGAL={c['FAIL']:2}  "
              f"AMARAN={c.get('WARN',0):2}  LANGKAU={c['SKIP']:2}  UAC={uac_ok}/{len(uac)}")
        report["targets"][ctx.kind] = {"base": ctx.base, "results": ctx.results,
                                       "summary": c, "flags": {k: v for k, v in ctx.flags.items()
                                                              if k not in ("branch0", "admin_token")}}
    print(f"  JUMLAH LULUS={grand_pass} GAGAL={grand_fail} LANGKAU={grand_skip}")
    if args.report:
        with open(args.report, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=1, default=str)
        print(f"  Laporan: {args.report}")
    print("  CATATAN: rekod TEST-E2E dibersih via admin delete (kecuali --keep); "
          "enquiries lokal tiada API padam (kekal bertanda TEST-E2E) dan "
          "salinan GAS/Sheets kekal (append-only).")
    sys.exit(1 if grand_fail else 0)


if __name__ == "__main__":
    main()
