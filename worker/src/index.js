/**
 * Bestari Worker — API production (Cloudflare Workers + D1 sahaja).
 *
 * Kontrak API SAMA dengan server.py + auth_api.py (lokal SQLite):
 *   /api/auth/*    daftar, jemputan, log masuk, Google, profil, tukar password
 *   /api/admin/*   kelulusan akaun, kandungan, laporan, audit
 *   /api/*         kandungan awam, chat peraturan (percuma), statistik, maklum balas
 *
 * Kos: tiada API AI berbayar. Chat menggunakan peraturan + data D1/JSON.
 * GAS/Sheets hanya cermin laporan; tiada tarik data dari Sheets.
 * Rahsia (wrangler secret): ADMIN_PASSWORD, MONITOR_GAS_URL, MONITOR_GAS_SECRET.
 * Vars awam (wrangler.toml): GOOGLE_CLIENT_ID_PUBLIC, ALLOWED_ORIGIN, GOOGLE_NEW_ROLE,
 *                            GOOGLE_TRUSTED_DOMAINS, BESTARI_DATA_URL.
 */
const STARTED = Date.now();
import { answer as prayerAnswer, day as prayerDay } from "./prayer.js";
const PAGES_BASE = "https://perisian-kreatif.github.io/Kumpulan-Tadika-Islam-Bestari";
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ROLES = ["admin", "guru", "ibu_bapa"];
const SELF_ROLES = ["guru", "ibu_bapa"];
const loginFails = {};
const chatHits = {};

const CORS = origin => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Admin-Token, Authorization",
});
const json = (obj, status = 200, origin = "*") =>
  new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS(origin),
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  });
const csvCell = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
const csvResponse = (filename, headers, rows, origin) =>
  new Response("\ufeff" + [headers, ...rows].map(r => r.map(csvCell).join(",")).join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Access-Control-Expose-Headers": "Content-Disposition",
      ...CORS(origin),
      "X-Content-Type-Options": "nosniff",
    },
  });

// Eksport CSV — senarai putih; tiada hash/password/token dikeluarkan.
const EXPORTS = {
  users: {
    file: "akaun-bestari.csv",
    headers: ["ID", "Emel", "Nama", "Peranan", "Status", "Sumber", "Aktif", "Dicipta", "Log masuk terakhir"],
    keys: ["id", "email", "name", "role", "status", "source", "is_active", "created_at", "last_login_at"],
    sql: `SELECT id,email,name,role,status,source,is_active,created_at,last_login_at FROM users ORDER BY id`,
  },
  pertanyaan: {
    file: "pertanyaan-bestari.csv",
    headers: ["ID", "Ibu bapa", "Telefon", "Umur anak", "Cawangan", "Mesej", "Status", "Tarikh"],
    keys: ["id", "parent", "phone", "age", "branch", "note", "status", "created_at"],
    sql: `SELECT id,parent,phone,age,branch,note,status,created_at FROM enquiries ORDER BY id`,
  },
  ulasan: {
    file: "ulasan-bestari.csv",
    headers: ["ID", "Nama", "Cawangan", "Rating", "Ulasan", "Status", "Tarikh"],
    keys: ["id", "name", "branch", "rating", "text", "status", "created_at"],
    sql: `SELECT id,name,branch,rating,text,status,created_at FROM reviews ORDER BY id`,
  },
  chat: {
    file: "chat-bestari.csv",
    headers: ["ID", "Soalan", "Jawapan", "Intent", "Tarikh"],
    keys: ["id", "question", "answer", "intent", "created_at"],
    sql: `SELECT id,question,answer,intent,created_at FROM chat_logs ORDER BY id`,
  },
  lawatan: {
    file: "lawatan-bestari.csv",
    headers: ["ID", "Path", "ID pelawat", "Negara", "Bandar", "Tarikh"],
    keys: ["id", "path", "visitor_id", "country", "city", "created_at"],
    sql: `SELECT id,path,visitor_id,country,city,created_at FROM visits ORDER BY id`,
  },
  audit: {
    file: "audit-bestari.csv",
    headers: ["ID", "Pelaku", "Tindakan", "Sasaran", "Butiran", "Tarikh"],
    keys: ["id", "actor_email", "action", "target_email", "detail", "created_at"],
    sql: `SELECT id,actor_email,action,target_email,detail,created_at FROM audit_log ORDER BY id`,
  },
  ralat: {
    file: "ralat-bestari.csv",
    headers: ["ID", "Mesej", "Sumber", "Tarikh"],
    keys: ["id", "message", "source", "created_at"],
    sql: `SELECT id,message,source,created_at FROM error_logs ORDER BY id`,
  },
  "laporan-dev": {
    file: "laporan-dev-bestari.csv",
    headers: ["ID", "Jenis", "Tajuk", "Butiran", "Keutamaan", "Status", "Pelapor", "Tarikh"],
    keys: ["id", "category", "title", "body", "priority", "status", "reporter", "created_at"],
    sql: `SELECT id,category,title,body,priority,status,reporter,created_at FROM dev_reports ORDER BY id`,
  },
};

// ------------------------------------------------------------------ utils ---
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function randomHex(bytes) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function hashPassword(password, saltHex, iterations = 100000) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: new TextEncoder().encode(saltHex), iterations, hash: "SHA-256" }, key, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, "0")).join("");
}
const pwEqual = (a = "", b = "") => a.length === b.length &&
  [...a].reduce((acc, ch, i) => acc | (ch.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
const nowSql = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const futureSql = days => new Date(Date.now() + days * 86400000).toISOString().replace("T", " ").slice(0, 19);
const todayMy = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
const clientIp = request => request.headers.get("CF-Connecting-IP") || "unknown";
const firstOf = async (env, sql, ...bind) => (await env.DB.prepare(sql).bind(...bind).first()) || {};
const rowsOf = async (env, sql, ...bind) => (await env.DB.prepare(sql).bind(...bind).all()).results || [];

async function fetchJson(url) {
  try {
    const r = await fetch(url, { cf: { cacheTtl: 300 } });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

function hitList(store, key, windowMs = 300000) {
  const now = Date.now();
  const hits = (store[key] || []).filter(t => now - t < windowMs);
  store[key] = hits;
  return hits;
}

// ----------------------------------------------------------------- schema ---
let schemaReady = false;
async function ensureSchema(env) {
  if (!env.DB) return false;
  if (schemaReady) return true;
  const D = env.DB;
  const run = sql => D.prepare(sql).run();
  await run(`CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, name TEXT DEFAULT '',
    role TEXT DEFAULT 'ibu_bapa', requested_role TEXT DEFAULT 'ibu_bapa',
    status TEXT DEFAULT 'menunggu', source TEXT DEFAULT 'daftar',
    password_hash TEXT DEFAULT '', salt TEXT DEFAULT '', iterations INTEGER DEFAULT 100000,
    google_sub TEXT, phone TEXT DEFAULT '', avatar TEXT DEFAULT '',
    is_active INTEGER DEFAULT 1, must_change INTEGER DEFAULT 0,
    approved_by TEXT DEFAULT '', approved_at TEXT, reject_reason TEXT DEFAULT '',
    last_login_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS sessions(
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS invite_tokens(
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL,
    consumed_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS audit_log(
    id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id INTEGER, actor_email TEXT DEFAULT 'legacy-admin',
    target_id INTEGER, target_email TEXT DEFAULT '', action TEXT NOT NULL,
    detail TEXT DEFAULT '', country TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS visits(
    id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT, visitor_id TEXT, ip_hash TEXT,
    country TEXT, city TEXT, region TEXT, colo TEXT, bot_score INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS chat_logs(
    id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT, answer TEXT, intent TEXT DEFAULT '',
    model TEXT DEFAULT 'rules', has_image INTEGER DEFAULT 0, country TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS feedback(
    id INTEGER PRIMARY KEY AUTOINCREMENT, rating TEXT, question TEXT, answer TEXT, country TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS error_logs(
    id INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT, source TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS dev_reports(
    id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT, title TEXT, body TEXT,
    priority TEXT DEFAULT 'Sederhana', reporter TEXT, status TEXT DEFAULT 'baru',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS enquiries(
    id INTEGER PRIMARY KEY AUTOINCREMENT, parent TEXT, phone TEXT, age TEXT, branch TEXT,
    note TEXT, status TEXT DEFAULT 'baru', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS reviews(
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, branch TEXT, rating INTEGER, text TEXT,
    status TEXT DEFAULT 'pending', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS bulletins(
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, body TEXT, audience TEXT DEFAULT 'umum',
    pinned INTEGER DEFAULT 0, template TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS events(
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, event_date TEXT, time_text TEXT, branch TEXT,
    audience TEXT, description TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS jobs(
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, branch TEXT, employment_type TEXT,
    description TEXT, closing_date TEXT, active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  await run(`CREATE TABLE IF NOT EXISTS programs(
    id TEXT PRIMARY KEY, title TEXT, age TEXT, color TEXT, points TEXT)`);
  await run(`CREATE TABLE IF NOT EXISTS qa_dynamic(
    id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT, keywords TEXT, answer TEXT,
    category TEXT DEFAULT '', active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);

  // Migrasi ringan DB lama — tambah kolum tanpa memadam data.
  const cols = ((await D.prepare(`PRAGMA table_info(users)`).all()).results || []).map(c => c.name);
  const addUser = {
    requested_role: `TEXT DEFAULT 'ibu_bapa'`, status: `TEXT DEFAULT 'aktif'`,
    source: `TEXT DEFAULT 'admin'`, google_sub: `TEXT`, phone: `TEXT DEFAULT ''`,
    avatar: `TEXT DEFAULT ''`, is_active: `INTEGER DEFAULT 1`, must_change: `INTEGER DEFAULT 0`,
    approved_by: `TEXT DEFAULT ''`, approved_at: `TEXT`, reject_reason: `TEXT DEFAULT ''`,
    updated_at: `TEXT DEFAULT CURRENT_TIMESTAMP`, last_login_at: `TEXT`,
  };
  for (const [col, def] of Object.entries(addUser))
    if (!cols.includes(col)) await run(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
  const chatCols = ((await D.prepare(`PRAGMA table_info(chat_logs)`).all()).results || []).map(c => c.name);
  if (!chatCols.includes("intent")) await run(`ALTER TABLE chat_logs ADD COLUMN intent TEXT DEFAULT ''`);
  if (!chatCols.includes("model")) await run(`ALTER TABLE chat_logs ADD COLUMN model TEXT DEFAULT 'rules'`);

  await run(`CREATE INDEX IF NOT EXISTS idx_users_status ON users(status)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_visits_day ON visits(created_at)`);
  await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google ON users(google_sub) WHERE google_sub IS NOT NULL`);

  if (!(await firstOf(env, `SELECT COUNT(*) AS n FROM programs`)).n) {
    const d = await fetchJson(env.BESTARI_DATA_URL || `${PAGES_BASE}/data/branches.json`);
    for (const p of d?.programs || []) {
      await env.DB.prepare(`INSERT OR IGNORE INTO programs VALUES (?,?,?,?,?)`)
        .bind(p.id, p.title, p.age, p.color, JSON.stringify(p.points || [])).run().catch(() => {});
    }
  }
  schemaReady = true;
  return true;
}

// ------------------------------------------------------------------ akaun ---
function pub(u, adminView = false) {
  if (!u || !u.id) return null;
  const out = {
    id: u.id, email: u.email, name: u.name || "", role: u.role, status: u.status,
    is_active: !!u.is_active, must_change: !!u.must_change,
    phone: u.phone || "", avatar: u.avatar || "", google_linked: !!u.google_sub,
    created_at: u.created_at || "", last_login_at: u.last_login_at || "",
  };
  if (adminView) Object.assign(out, {
    requested_role: u.requested_role || "", source: u.source || "",
    approved_by: u.approved_by || "", approved_at: u.approved_at || "",
    reject_reason: u.reject_reason || "",
  });
  return out;
}

async function audit(env, actorId, actorEmail, targetId, targetEmail, action, detail = "", country = "") {
  await env.DB.prepare(`INSERT INTO audit_log(actor_id,actor_email,target_id,target_email,action,detail,country)
    VALUES (?,?,?,?,?,?,?)`).bind(actorId, String(actorEmail).slice(0, 200), targetId,
    String(targetEmail).slice(0, 200), action.slice(0, 60), String(detail).slice(0, 500), country)
    .run().catch(() => {});
}

function gasReport(env, ctx, kind, payload) {
  if (!env.MONITOR_GAS_URL) return;
  const safe = Object.fromEntries(Object.entries(payload)
    .filter(([k]) => !/password|token|hash|salt|sub|credential|secret/i.test(k)));
  const p = fetch(env.MONITOR_GAS_URL, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, secret: env.MONITOR_GAS_SECRET || "", payload: safe }),
  }).then(async r => { if (!r.ok) console.error("gasReport gagal:", kind, r.status); })
    .catch(e => console.error("gasReport ralat:", kind, String(e).slice(0, 160)));
  if (ctx?.waitUntil) ctx.waitUntil(p);
}
const mirrorUser = (env, ctx, u, status) => gasReport(env, ctx, "pengguna", {
  nama: u.name || "", emel: u.email || "", peranan: u.role || "", status,
  sumber: u.source || "", sumber_diminta: u.requested_role || "",
});

async function sessionUser(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const u = await firstOf(env,
    `SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
     WHERE s.token_hash=? AND s.expires_at>?`, await sha256Hex(token), nowSql());
  return u?.id && u.is_active && u.status === "aktif" ? u : null;
}
async function issueSession(env, user) {
  const token = randomHex(32);
  await env.DB.prepare(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)`)
    .bind(await sha256Hex(token), user.id, futureSql(7)).run();
  await env.DB.prepare(`UPDATE users SET last_login_at=?,updated_at=? WHERE id=?`)
    .bind(nowSql(), nowSql(), user.id).run();
  return token;
}
function blockReason(u) {
  if (!u?.id) return "emel / password tidak betul";
  if (u.status === "menunggu") return "akaun anda masih menunggu kelulusan admin";
  if (u.status === "ditolak") return "akaun anda ditolak — hubungi admin";
  if (u.status === "jemputan") return "akaun jemputan — sila tetapkan password melalui pautan jemputan";
  if (!u.is_active) return "akaun tidak aktif — hubungi admin";
  return null;
}
const adminPassword = env => env.ADMIN_PASSWORD || env.BESTARI_ADMIN_PASSWORD || "";
const googleClientId = env => env.GOOGLE_CLIENT_ID_PUBLIC || env.GOOGLE_CLIENT_ID || "";

async function handleAuth(request, env, origin, url, ctx) {
  const p = url.pathname;
  if (!(await ensureSchema(env)))
    return json({ ok: false, error: "Pangkalan data (D1) belum dikonfigurasi." }, 503, origin);
  const body = async () => { try { return await request.json(); } catch { return null; } };
  const ip = "auth:" + clientIp(request);

  if (p === "/api/auth/register" && request.method === "POST") {
    const b = await body();
    if (!b) return json({ ok: false, error: "JSON tidak sah" }, 400, origin);
    const email = String(b.email || "").trim().toLowerCase();
    const name = String(b.name || "").trim().slice(0, 120);
    const role = SELF_ROLES.includes(b.role) ? b.role : "ibu_bapa";
    if (!EMAIL_RE.test(email) || !name) return json({ ok: false, error: "emel/nama tidak sah" }, 400, origin);
    if (String(b.password || "").length < 8) return json({ ok: false, error: "password minimum 8 aksara" }, 400, origin);
    if ((await firstOf(env, `SELECT id FROM users WHERE email=?`, email)).id)
      return json({ ok: false, error: "emel telah digunakan" }, 400, origin);
    const salt = randomHex(16);
    const hash = await hashPassword(String(b.password), salt);
    const r = await env.DB.prepare(
      `INSERT INTO users(email,name,role,requested_role,status,source,password_hash,salt,iterations)
       VALUES (?,?,?,?,?,?,?,?,?)`)
      .bind(email, name, role, role, "menunggu", "daftar", hash, salt, 100000).run();
    const u = { id: r.meta?.last_row_id, email, name, role, requested_role: role, source: "daftar" };
    await audit(env, null, "daftar", u.id, email, "register", `peranan_diminta=${role}`, request.cf?.country || "");
    mirrorUser(env, ctx, u, "menunggu");
    return json({ ok: true, id: u.id, status: "menunggu",
      message: "Pendaftaran diterima. Akaun belum aktif — pihak sekolah akan semak & luluskan." }, 201, origin);
  }

  if (p === "/api/auth/accept-invite" && request.method === "POST") {
    const b = await body();
    if (!b) return json({ ok: false, error: "JSON tidak sah" }, 400, origin);
    if (String(b.password || "").length < 8) return json({ ok: false, error: "password minimum 8 aksara" }, 400, origin);
    const th = await sha256Hex(String(b.token || ""));
    const inv = await firstOf(env, `SELECT * FROM invite_tokens WHERE token_hash=? AND consumed_at IS NULL`, th);
    if (!inv.id || inv.expires_at < nowSql())
      return json({ ok: false, error: "token jemputan tidak sah/telah tamat" }, 400, origin);
    const u = await firstOf(env, `SELECT * FROM users WHERE id=?`, inv.user_id);
    if (!u.id || u.status !== "jemputan")
      return json({ ok: false, error: "jemputan tidak lagi sah" }, 400, origin);
    const salt = randomHex(16);
    const hash = await hashPassword(String(b.password), salt);
    const name = String(b.name || "").trim().slice(0, 120);
    await env.DB.prepare(`UPDATE invite_tokens SET consumed_at=? WHERE token_hash=?`).bind(nowSql(), th).run();
    await env.DB.prepare(`UPDATE users SET password_hash=?,salt=?,iterations=?,name=COALESCE(NULLIF(?,''),name),
      status='aktif',approved_by='invite',approved_at=?,updated_at=? WHERE id=?`)
      .bind(hash, salt, 100000, name, nowSql(), nowSql(), u.id).run();
    await audit(env, u.id, u.email, u.id, u.email, "invite_accept", `peranan=${u.role}`, request.cf?.country || "");
    const fresh = await firstOf(env, `SELECT * FROM users WHERE id=?`, u.id);
    mirrorUser(env, ctx, fresh, "aktif");
    return json({ ok: true, token: await issueSession(env, fresh), user: pub(fresh) }, 200, origin);
  }

  if (p === "/api/auth/login" && request.method === "POST") {
    const fails = hitList(loginFails, ip);
    if (fails.length >= 5) return json({ ok: false, error: "Terlalu banyak percubaan log masuk. Cuba lagi dalam 5 minit." }, 429, origin);
    const b = await body();
    if (!b) return json({ ok: false, error: "JSON tidak sah" }, 400, origin);
    const email = String(b.email || "").trim().toLowerCase();
    const u = email ? await firstOf(env, `SELECT * FROM users WHERE email=?`, email) : {};
    let reason = blockReason(u.id ? u : null);
    if (!reason) {
      const cand = await hashPassword(String(b.password || ""), u.salt, u.iterations || 100000);
      if (!pwEqual(cand, u.password_hash || "")) reason = "emel / password tidak betul";
    }
    if (reason) { fails.push(Date.now()); return json({ ok: false, error: reason }, 401, origin); }
    delete loginFails[ip];
    return json({ ok: true, token: await issueSession(env, u), user: pub(u) }, 200, origin);
  }

  if (p === "/api/auth/google" && request.method === "POST") {
    const clientId = googleClientId(env);
    if (!clientId) return json({ ok: false, error: "Google Sign-In belum dikonfigurasi (GOOGLE_CLIENT_ID_PUBLIC)." }, 503, origin);
    const b = await body();
    if (!b) return json({ ok: false, error: "JSON tidak sah" }, 400, origin);
    const info = await fetchJson(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(String(b.credential || ""))}`);
    const ok = info && info.aud === clientId && String(info.email_verified).toLowerCase() === "true"
      && String(info.iss || "").includes("accounts.google.com") && info.email && info.sub;
    if (!ok) return json({ ok: false, error: "token Google tidak sah" }, 401, origin);
    const email = String(info.email).toLowerCase();
    const sub = String(info.sub);
    let u = await firstOf(env, `SELECT * FROM users WHERE google_sub=?`, sub);
    if (!u.id) {
      u = await firstOf(env, `SELECT * FROM users WHERE email=?`, email);
      if (u.id) {
        await env.DB.prepare(`UPDATE users SET google_sub=?,updated_at=? WHERE id=?`).bind(sub, nowSql(), u.id).run();
        u = { ...u, google_sub: sub };
      }
    }
    if (!u.id) {
      const newRole = SELF_ROLES.includes(env.GOOGLE_NEW_ROLE) ? env.GOOGLE_NEW_ROLE : "ibu_bapa";
      const trusted = String(env.GOOGLE_TRUSTED_DOMAINS || "").split(",")
        .map(s => s.trim().toLowerCase().replace(/^@/, "")).filter(Boolean);
      const status = trusted.includes(email.split("@")[1] || "") ? "aktif" : "menunggu";
      const salt = randomHex(16);
      const hash = await hashPassword(randomHex(32), salt);
      const name = String(info.name || email).slice(0, 120);
      const r = await env.DB.prepare(
        `INSERT INTO users(email,name,role,requested_role,status,source,password_hash,salt,iterations,google_sub)
         VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .bind(email, name, newRole, newRole, status, "google", hash, salt, 100000, sub).run();
      u = { id: r.meta?.last_row_id, email, name, role: newRole, requested_role: newRole,
            source: "google", status, is_active: 1, google_sub: sub };
      await audit(env, null, "google", u.id, email, "google_register",
        `status=${status} peranan_diminta=${newRole}`, request.cf?.country || "");
      mirrorUser(env, ctx, u, status);
      if (status !== "aktif")
        return json({ ok: false, status: "menunggu",
          error: "Akaun Google diterima tetapi masih menunggu kelulusan admin." }, 200, origin);
    }
    const reason = blockReason(u);
    if (reason) return json({ ok: false, error: reason }, 401, origin);
    return json({ ok: true, token: await issueSession(env, u), user: pub(u) }, 200, origin);
  }

  if (p === "/api/auth/me" && request.method === "GET") {
    const u = await sessionUser(request, env);
    return u ? json({ ok: true, user: pub(u) }, 200, origin)
             : json({ ok: false, error: "sesi tidak sah" }, 401, origin);
  }

  if (p === "/api/auth/logout" && request.method === "POST") {
    const auth = request.headers.get("Authorization") || "";
    if (auth.startsWith("Bearer ")) {
      const th = await sha256Hex(auth.slice(7).trim());
      await env.DB.prepare(`DELETE FROM sessions WHERE token_hash=?`).bind(th).run();
    }
    return json({ ok: true }, 200, origin);
  }

  if (p === "/api/auth/profile" && request.method === "POST") {
    const u = await sessionUser(request, env);
    if (!u) return json({ ok: false, error: "sesi tidak sah" }, 401, origin);
    const b = await body();
    if (!b) return json({ ok: false, error: "JSON tidak sah" }, 400, origin);
    const name = String(b.name || "").trim().slice(0, 120);
    const phone = String(b.phone || "").trim().slice(0, 20);
    if (!name) return json({ ok: false, error: "nama diperlukan" }, 400, origin);
    if (phone && !/^[+0-9][0-9\s-]{5,19}$/.test(phone))
      return json({ ok: false, error: "no. telefon tidak sah" }, 400, origin);
    let avatar = u.avatar || "";
    if ("avatar" in b) {
      const a = String(b.avatar || "");
      if (a === "") avatar = "";
      else if (/^data:image\/(png|jpeg|jpg|webp);base64,/.test(a) && a.length < 400000) avatar = a;
      else return json({ ok: false, error: "gambar profil tidak sah/terlalu besar" }, 400, origin);
    }
    await env.DB.prepare(`UPDATE users SET name=?,phone=?,avatar=?,updated_at=? WHERE id=?`)
      .bind(name, phone, avatar, nowSql(), u.id).run();
    return json({ ok: true, user: pub({ ...u, name, phone, avatar }) }, 200, origin);
  }

  if (p === "/api/auth/change-password" && request.method === "POST") {
    const u = await sessionUser(request, env);
    if (!u) return json({ ok: false, error: "sesi tidak sah" }, 401, origin);
    const b = await body();
    if (!b) return json({ ok: false, error: "JSON tidak sah" }, 400, origin);
    const newPw = String(b.new_password || "");
    if (newPw.length < 8) return json({ ok: false, error: "password baharu minimum 8 aksara" }, 400, origin);
    const cand = await hashPassword(String(b.current_password || ""), u.salt, u.iterations || 100000);
    if (!pwEqual(cand, u.password_hash || ""))
      return json({ ok: false, error: "password semasa tidak betul" }, 401, origin);
    const salt = randomHex(16);
    const hash = await hashPassword(newPw, salt);
    await env.DB.prepare(`UPDATE users SET password_hash=?,salt=?,iterations=100000,must_change=0,updated_at=? WHERE id=?`)
      .bind(hash, salt, nowSql(), u.id).run();
    const auth = request.headers.get("Authorization") || "";
    const curHash = await sha256Hex(auth.startsWith("Bearer ") ? auth.slice(7).trim() : "");
    await env.DB.prepare(`DELETE FROM sessions WHERE user_id=? AND token_hash!=?`).bind(u.id, curHash).run();
    await audit(env, u.id, u.email, u.id, u.email, "password_change", "", request.cf?.country || "");
    return json({ ok: true }, 200, origin);
  }

  return json({ error: "not found" }, 404, origin);
}

// --------------------------------------------------------------- kandungan ---
async function loadContent(env) {
  const d = await fetchJson(env.BESTARI_DATA_URL || `${PAGES_BASE}/data/branches.json`);
  let programs = (d?.programs || []).map(p => ({ ...p, points: p.points || [] }));
  const dbPrograms = await rowsOf(env, `SELECT * FROM programs ORDER BY title`).catch(() => []);
  for (const p of dbPrograms) {
    let points = [];
    try { points = JSON.parse(p.points || "[]"); } catch {}
    const next = { id: p.id, title: p.title, age: p.age || "", color: p.color || "blue", points };
    const i = programs.findIndex(x => x.id === next.id);
    if (i >= 0) programs[i] = next; else programs.push(next);
  }
  return {
    branches: d?.branches || [],
    programs,
    quotes: d?.quotes || [],
    activities: d?.activities || [],
  };
}

async function handlePublic(request, env, origin, url, ctx) {
  const p = url.pathname;
  const method = request.method;
  const today = todayMy();

  if (method === "GET" && p === "/api/content") {
    await ensureSchema(env);
    const c = await loadContent(env);
    return json({ branches: c.branches, programs: c.programs, quotes: c.quotes, activities: c.activities }, 200, origin);
  }
  if (method === "GET" && p === "/api/branches") {
    const c = await loadContent(env);
    return json(c.branches, 200, origin);
  }
  if (method === "GET" && p === "/api/random") {
    const c = await loadContent(env);
    const pool = url.searchParams.get("type") === "activity" ? c.activities : c.quotes;
    return json({ text: pool.length ? pool[Math.floor(Math.random() * pool.length)] : "" }, 200, origin);
  }
  if (method === "GET" && p === "/api/prayer-times") {
    const date = url.searchParams.get("date") || "";
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
      return json({ error: "Format tarikh: YYYY-MM-DD" }, 400, origin);
    const d = prayerDay(date);
    if (!d) return json({ error: "Tiada data waktu solat untuk tarikh itu (2026–2027)." }, 404, origin);
    return json(d, 200, origin);
  }
  if (method === "GET" && p === "/api/events") {
    await ensureSchema(env);
    const rows = await rowsOf(env,
      `SELECT * FROM events WHERE event_date='' OR event_date>=? ORDER BY event_date='',event_date,id DESC LIMIT 12`, today);
    if (rows.length) return json(rows, 200, origin);
    const s = await fetchJson(env.BESTARI_EVENTS_URL || `${PAGES_BASE}/static-api/events.json`);
    return json(Array.isArray(s) ? s : s?.events || [], 200, origin);
  }
  if (method === "GET" && p === "/api/bulletins") {
    await ensureSchema(env);
    const aud = url.searchParams.get("audience") || "";
    const rows = aud
      ? await rowsOf(env, `SELECT * FROM bulletins WHERE audience=? ORDER BY pinned DESC,id DESC LIMIT 20`, aud)
      : await rowsOf(env, `SELECT * FROM bulletins ORDER BY pinned DESC,id DESC LIMIT 20`);
    if (rows.length) return json(rows, 200, origin);
    const s = await fetchJson(env.BESTARI_BULLETINS_URL || `${PAGES_BASE}/static-api/bulletins.json`);
    return json(Array.isArray(s) ? s : s?.bulletins || [], 200, origin);
  }
  if (method === "GET" && p === "/api/jobs") {
    await ensureSchema(env);
    const rows = await rowsOf(env,
      `SELECT * FROM jobs WHERE active=1 AND (closing_date='' OR closing_date>=?)
       ORDER BY closing_date='',closing_date,id DESC`, today);
    if (rows.length) return json(rows, 200, origin);
    const s = await fetchJson(env.BESTARI_JOBS_URL || `${PAGES_BASE}/static-api/jobs.json`);
    return json(Array.isArray(s) ? s : s?.jobs || [], 200, origin);
  }
  if (method === "GET" && p === "/api/reviews") {
    await ensureSchema(env);
    return json(await rowsOf(env,
      `SELECT id,name,branch,rating,text,created_at FROM reviews WHERE status='approved' ORDER BY id DESC LIMIT 20`), 200, origin);
  }
  if (method === "POST" && p === "/api/log") {
    await ensureSchema(env);
    let b = {}; try { b = await request.json(); } catch {}
    await env.DB.prepare(`INSERT INTO error_logs(message,source) VALUES (?,?)`)
      .bind(String(b.message || "").slice(0, 500), String(b.source || "").slice(0, 200)).run();
    return json({ ok: true }, 200, origin);
  }
  if (method === "POST" && (p === "/api/enquiry" || p === "/api/review")) {
    if (!(await ensureSchema(env)))
      return json({ ok: false, error: "Pangkalan data belum dikonfigurasi." }, 503, origin);
    let b = {};
    try { b = await request.json(); } catch { return json({ ok: false, error: "JSON tidak sah" }, 400, origin); }
    const country = request.cf?.country || "";
    if (p === "/api/enquiry") {
      const parent = String(b.parent || "").trim();
      const phone = String(b.phone || "").trim();
      if (!parent || !phone) return json({ ok: false, error: "Nama dan no. telefon diperlukan." }, 400, origin);
      const row = [parent.slice(0, 120), phone.slice(0, 30), String(b.age || "").slice(0, 40),
        String(b.branch || "").slice(0, 120), String(b.note || "").slice(0, 1000)];
      const r = await env.DB.prepare(`INSERT INTO enquiries(parent,phone,age,branch,note) VALUES (?,?,?,?,?)`)
        .bind(...row).run();
      gasReport(env, ctx, "pendaftaran", { nama: row[0], telefon: row[1], umur_anak: row[2],
        cawangan: row[3], mesej: row[4], negara: country });
      return json({ ok: true, id: r.meta?.last_row_id,
        message: "Pertanyaan diterima. Pihak cawangan akan menghubungi anda." }, 201, origin);
    }
    const name = String(b.name || "").trim();
    const text = String(b.text || "").trim();
    if (!name || !text) return json({ ok: false, error: "Nama dan ulasan diperlukan." }, 400, origin);
    let rating = parseInt(b.rating || 5, 10);
    if (!Number.isFinite(rating)) rating = 5;
    rating = Math.max(1, Math.min(5, rating));
    const r = await env.DB.prepare(`INSERT INTO reviews(name,branch,rating,text) VALUES (?,?,?,?)`)
      .bind(name.slice(0, 120), String(b.branch || "").slice(0, 120), rating, text.slice(0, 1000)).run();
    gasReport(env, ctx, "ulasan", { nama: name.slice(0, 120), cawangan: String(b.branch || ""),
      rating, ulasan: text.slice(0, 1000), negara: country });
    return json({ ok: true, id: r.meta?.last_row_id,
      message: "Terima kasih! Ulasan anda menunggu kelulusan pengurusan." }, 201, origin);
  }
  if (method === "POST" && p === "/api/feedback") {
    if (!(await ensureSchema(env))) return json({ ok: true, stored: false }, 200, origin);
    let b = {}; try { b = await request.json(); } catch {}
    const rating = b.rating === "down" ? "down" : "up";
    const question = String(b.question || "").slice(0, 500);
    const answer = String(b.answer || "").slice(0, 2000);
    const country = request.cf?.country || "";
    await env.DB.prepare(`INSERT INTO feedback(rating,question,answer,country) VALUES (?,?,?,?)`)
      .bind(rating, question, answer, country).run();
    gasReport(env, ctx, "feedback", { rating, question, answer, country });
    return json({ ok: true }, 200, origin);
  }
  if (method === "POST" && (p === "/api/track" || p === "/api/visit")) {
    if (!(await ensureSchema(env))) return json({ counted: false }, 200, origin);
    const ua = (request.headers.get("User-Agent") || "").toLowerCase();
    const cf = request.cf || {};
    const bot = cf.botManagement?.verifiedBot === true ||
      (typeof cf.botManagement?.score === "number" && cf.botManagement.score < 30) ||
      /bot|crawler|spider|headless|curl|wget/.test(ua);
    let b = {}; try { b = await request.json(); } catch {}
    if (bot) return json({ counted: false, reason: "bot" }, 200, origin);
    const ip = clientIp(request);
    const ipHash = ip !== "unknown" ? await sha256Hex(`${ip}|${todayMy()}|bestari`) : "";
    const visitorId = /^[a-zA-Z0-9-]{8,80}$/.test(b.visitor_id || "") ? String(b.visitor_id) : "";
    await env.DB.prepare(`INSERT INTO visits(path,visitor_id,ip_hash,country,city,region,colo,bot_score)
      VALUES (?,?,?,?,?,?,?,?)`).bind(String(b.path || "/").slice(0, 200), visitorId, ipHash,
      cf.country || "", cf.city || "", cf.region || "", cf.colo || "", null).run();
    return json({ counted: true, country: cf.country || "" }, 200, origin);
  }
  return null;
}

async function handleStats(env, origin) {
  const zero = { visitors_today: 0, visitors_total: 0, pageviews_today: 0, pageviews_total: 0, configured: false };
  if (!(await ensureSchema(env))) return json(zero, 200, origin);
  const uniq = `COUNT(DISTINCT COALESCE(NULLIF(visitor_id,''), ip_hash))`;
  const today = `date(created_at,'+8 hours')=date('now','+8 hours')`;
  const [ut, ua, pt, pa] = await Promise.all([
    firstOf(env, `SELECT ${uniq} AS n FROM visits WHERE ${today}`),
    firstOf(env, `SELECT ${uniq} AS n FROM visits`),
    firstOf(env, `SELECT COUNT(*) AS n FROM visits WHERE ${today}`),
    firstOf(env, `SELECT COUNT(*) AS n FROM visits`),
  ]);
  return json({
    visitors_today: ut?.n || 0, visitors_total: ua?.n || 0,
    pageviews_today: pt?.n || 0, pageviews_total: pa?.n || 0, configured: true,
  }, 200, origin);
}

// ------------------------------------------------------- chat peraturan ---
const STOPWORDS = new Set(["taman", "bestari", "islam", "tadika", "taska", "dan", "yang", "di", "ke",
  "ada", "cawangan", "senarai", "senaraikan", "branch", "mana", "kat"]);
const SUGGEST = ["Waktu solat hari ini", "Senaraikan cawangan", "Cara mendaftar", "Event semasa"];
const hasWord = (text, ...words) =>
  words.some(w => new RegExp(`(?<![a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z])`).test(text));

function matchBranch(text, branches) {
  let best = null, score = 0;
  const words = new Set((text.match(/[a-z]{3,}/g) || []).filter(w => !STOPWORDS.has(w)));
  for (const b of branches) {
    const hay = `${b.name} ${b.address}`.toLowerCase();
    const s = [...words].filter(w => hay.includes(w)).length;
    if (s > score) { best = b; score = s; }
  }
  return score ? best : null;
}

async function matchDynamic(env, text) {
  const list = await rowsOf(env, `SELECT * FROM qa_dynamic WHERE active=1`).catch(() => []);
  let best = null, score = 0;
  for (const r of list) {
    let keys = String(r.keywords || "").split(/[,;]/).map(k => k.trim().toLowerCase()).filter(Boolean);
    if (!keys.length) keys = (String(r.question || "").toLowerCase().match(/[a-z]{3,}/g) || []).filter(w => !STOPWORDS.has(w));
    const s = keys.filter(k => k && text.includes(k)).length;
    if (s > score) { best = r; score = s; }
  }
  return score ? best.answer : null;
}

async function chatReply(env, message) {
  const t = (message || "").trim().toLowerCase();
  if (!t) return { reply: "Taip soalan anda — saya boleh bantu tentang cawangan, program, pendaftaran, event, buletin dan waktu solat.", intent: "empty", suggestions: ["Waktu solat hari ini", "Senaraikan cawangan"] };
  if (/(assalamualaikum|salam|hello|helo|hi|hai)\b/.test(t) || t.includes("selamat"))
    return { reply: "Salam! 👋 Saya Pembantu Bestari. Saya boleh bantu cari cawangan, program Taska/Tadika/Pratahfiz, waktu solat, event, buletin atau cara mendaftar.",
      intent: "greeting", suggestions: SUGGEST };
  if (t.includes("terima kasih") || t.includes("thank"))
    return { reply: "Sama-sama 😊 Jika perlukan bantuan lain, tanya sahaja — saya di sini 24 jam.", intent: "thanks",
      suggestions: ["Cara mendaftar", "Senaraikan cawangan"] };

  // Waktu solat didahulukan supaya soalan seperti "subuh" tidak tersalah faham.
  const prayer = prayerAnswer(t);
  if (prayer) return { reply: prayer, intent: "prayer", suggestions: ["Waktu solat esok", "Cara mendaftar", "Senaraikan cawangan"] };

  const c = await loadContent(env);
  const b = matchBranch(t, c.branches);
  if (b) return {
    reply: `${b.name}\nAlamat: ${b.address}\n${b.reg ? "Pendaftaran: " + b.reg : "No. pendaftaran: sila tanya cawangan"} · Sejak ${b.since}`,
    intent: "branch", suggestions: ["Cara mendaftar", "Senaraikan cawangan"] };
  if (["pratahfiz", "tahfiz", "hafaz"].some(k => t.includes(k)))
    return { reply: "Pratahfiz ialah program pengenalan hafazan untuk anak Tadika: surah pilihan Juz Amma, azan, nasyid dan adab harian.",
      intent: "pratahfiz", suggestions: ["Umur Tadika & Taska", "Cara mendaftar"] };
  if (["aktiviti", "activity", "main apa"].some(k => t.includes(k)))
    return { reply: "Aktiviti hari ini: " + (c.activities.length ? c.activities[Math.floor(Math.random() * c.activities.length)] : "bermain sambil belajar"),
      intent: "activity", suggestions: ["Kata semangat lain", "Cara mendaftar"] };
  if (["kata semangat", "semangat", "quote", "motivasi"].some(k => t.includes(k)))
    return { reply: c.quotes.length ? c.quotes[Math.floor(Math.random() * c.quotes.length)] : "Teruskan usaha — anak belajar daripada kita.",
      intent: "quote", suggestions: ["Aktiviti anak hari ini", "Senaraikan cawangan"] };
  if (["daftar", "mendaftar", "yuran", "fee", "harga", "kemasukan", "syarat"].some(k => t.includes(k)))
    return { reply: "Cara mendaftar: 1) Pilih cawangan, 2) Isi borang “Tanya pendaftaran” di laman ini, 3) Pihak cawangan akan hubungi anda. Yuran berbeza mengikut cawangan — tanya cawangan pilihan anda untuk kadar terkini.",
      intent: "register", suggestions: ["Senaraikan cawangan", "Umur Tadika & Taska"] };
  if (["taska", "3 bulan", "bawah 4"].some(k => t.includes(k)))
    return { reply: "Taska untuk anak 3 bulan hingga 4 tahun: asuhan penuh kasih sayang, doa harian, pengenalan adab dan bermain sambil belajar.",
      intent: "taska", suggestions: ["Umur Tadika & Taska", "Cara mendaftar"] };
  if (["tadika", "4 – 6", "4-6", "umur", "age"].some(k => t.includes(k)))
    return { reply: "Tadika untuk anak 4 hingga 6 tahun: Bahasa Inggeris dan Bahasa Malaysia, pendidikan Islam, dan persediaan ke sekolah rendah.",
      intent: "tadika", suggestions: ["Cara mendaftar", "Senaraikan cawangan"] };
  if (["event", "acara", "sambutan"].some(k => t.includes(k))) {
    const ev = await rowsOf(env, `SELECT title,event_date,branch FROM events WHERE event_date>=? ORDER BY event_date LIMIT 5`, todayMy()).catch(() => []);
    if (!ev.length) return { reply: "Belum ada event semasa yang diumumkan. Semak bahagian Event di laman utama.", intent: "events", suggestions: ["Buletin terkini", "Cara mendaftar"] };
    return { reply: "Event semasa:\n" + ev.map(e => `• ${e.event_date} — ${e.title} (${e.branch || "semua cawangan"})`).join("\n"),
      intent: "events", suggestions: ["Buletin terkini", "Jawatan kosong"] };
  }
  if (["jawatan", "kerja kosong", "kerjaya", "vacancy", "job"].some(k => t.includes(k))) {
    const jb = await rowsOf(env, `SELECT title,branch,closing_date FROM jobs WHERE active=1 AND (closing_date='' OR closing_date>=?) ORDER BY id DESC LIMIT 5`, todayMy()).catch(() => []);
    if (!jb.length) return { reply: "Tiada jawatan kosong pada masa ini. Terima kasih atas minat anda kepada Bestari.", intent: "jobs", suggestions: ["Senaraikan cawangan", "Buletin terkini"] };
    return { reply: "Jawatan kosong:\n" + jb.map(j => `• ${j.title} — ${j.branch || "sila tanya"}${j.closing_date ? ` (tutup ${j.closing_date})` : ""}`).join("\n"),
      intent: "jobs", suggestions: ["Cara mendaftar", "Senaraikan cawangan"] };
  }
  if (["buletin", "hebahan", "pengumuman"].some(k => t.includes(k))) {
    const bu = await rowsOf(env, `SELECT title,audience FROM bulletins ORDER BY pinned DESC,id DESC LIMIT 5`).catch(() => []);
    if (!bu.length) return { reply: "Belum ada buletin terkini. Hebahan ibu bapa & guru akan dipaparkan di bahagian Buletin.", intent: "bulletins", suggestions: ["Event semasa", "Jawatan kosong"] };
    return { reply: "Buletin terkini:\n" + bu.map(x => `• ${x.title} [${x.audience}]`).join("\n"),
      intent: "bulletins", suggestions: ["Event semasa", "Jawatan kosong"] };
  }
  if (["telefon", "phone", "hubungi", "whatsapp", "contact"].some(k => t.includes(k)))
    return { reply: "Buat masa ini nombor telefon cawangan belum dipaparkan di laman. Isi borang pendaftaran dan tulis soalan anda — cawangan akan hubungi anda semula.",
      intent: "contact", suggestions: ["Cara mendaftar", "Senaraikan cawangan"] };
  if (["cawangan", "alamat", "lokasi", "di mana", "branch", "senarai"].some(k => t.includes(k)))
    return { reply: "Cawangan kami:\n" + c.branches.map(x => `• ${x.name} — ${x.address}`).join("\n"),
      intent: "branches", suggestions: ["Cara mendaftar", "Umur Tadika & Taska"] };
  for (const p of c.programs) {
    if (t.includes(String(p.title).toLowerCase()) || t.includes(String(p.id).toLowerCase()))
      return { reply: `${p.title} (${p.age}): ` + (p.points || []).join("; "), intent: "program",
        suggestions: ["Cara mendaftar", "Senaraikan cawangan"] };
  }
  const dyn = await matchDynamic(env, t);
  if (dyn) return { reply: dyn, intent: "dynamic", suggestions: ["Cara mendaftar", "Senaraikan cawangan"] };
  return { reply: "Maaf, saya belum faham soalan itu. Saya boleh bantu tentang cawangan, program (Taska/Tadika/Pratahfiz), waktu solat, event, buletin, jawatan kosong dan cara mendaftar. Cuba tanya salah satu, atau isi borang “Tanya pendaftaran”.",
    intent: "fallback", suggestions: ["Senaraikan cawangan", "Cara mendaftar", "Waktu solat hari ini"] };
}

async function handleChat(request, env, origin, ctx) {
  if (!(await ensureSchema(env))) return json({ ok: false, error: "Pangkalan data belum dikonfigurasi." }, 503, origin);
  const key = "chat:" + clientIp(request);
  const hits = hitList(chatHits, key, 60000);
  if (hits.length >= 10) return json({ ok: false, error: "Terlalu banyak mesej. Cuba lagi sebentar." }, 429, origin);
  hits.push(Date.now());
  let b = {};
  try { b = await request.json(); } catch { return json({ ok: false, error: "JSON tidak sah" }, 400, origin); }
  const message = String(b.message || "").trim().slice(0, 500);
  if (!message) return json({ ok: false, error: "Mesej kosong" }, 400, origin);
  const out = await chatReply(env, message);
  const country = request.cf?.country || "";
  await env.DB.prepare(`INSERT INTO chat_logs(question,answer,intent,model,country) VALUES (?,?,?,?,?)`)
    .bind(message, out.reply.slice(0, 2000), out.intent, "rules", country).run().catch(() => {});
  if (out.intent === "fallback") gasReport(env, ctx, "soalan_baru", { soalan: message, negara: country });
  return json(out, 200, origin);
}

// ---------------------------------------------------------------- pentadbir ---
async function handleAdmin(request, env, origin, url, ctx) {
  const p = url.pathname;
  if (p === "/api/admin/login" && request.method === "POST") {
    const pass = adminPassword(env);
    if (!pass) return json({ ok: false, error: "ADMIN_PASSWORD belum ditetapkan pada Worker (wrangler secret put ADMIN_PASSWORD)." }, 503, origin);
    const key = "admin:" + clientIp(request);
    const fails = hitList(loginFails, key);
    if (fails.length >= 5) return json({ ok: false, error: "Terlalu banyak percubaan. Cuba lagi dalam 5 minit." }, 429, origin);
    let b = {}; try { b = await request.json(); } catch {}
    const ok = pwEqual(String(b.password || ""), pass);
    if (ok) delete loginFails[key]; else fails.push(Date.now());
    return json({ ok, error: ok ? null : "password tidak betul" }, ok ? 200 : 401, origin);
  }

  if (!(await ensureSchema(env))) return json({ ok: false, error: "D1 belum dikonfigurasi." }, 503, origin);
  const legacyOk = !!adminPassword(env) && pwEqual(request.headers.get("X-Admin-Token") || "", adminPassword(env));
  const sess = legacyOk ? null : await sessionUser(request, env);
  if (!legacyOk && !(sess && sess.role === "admin"))
    return json({ error: "sesi admin tidak sah" }, 401, origin);
  const actorId = sess ? sess.id : null;
  const actorEmail = sess ? sess.email : "bootstrap-admin";
  const country = request.cf?.country || "";
  let body = {};
  if (request.method === "POST") {
    try { body = await request.json(); } catch { return json({ error: "JSON tidak sah" }, 400, origin); }
  }
  const getUser = async id => firstOf(env, `SELECT * FROM users WHERE id=?`, Number(id));
  const cnt = async sql => (await firstOf(env, sql)).n || 0;

  if (p === "/api/admin/export" && request.method === "GET") {
    const table = new URL(request.url).searchParams.get("table") || "users";
    const spec = EXPORTS[table];
    if (!spec) return json({ error: "jenis eksport tidak sah" }, 400, origin);
    const data = await rowsOf(env, spec.sql);
    return csvResponse(spec.file, spec.headers, data.map(r => spec.keys.map(k => r[k])), origin);
  }

  if (p === "/api/admin/status" && request.method === "GET") {
    const unique = `COUNT(DISTINCT COALESCE(NULLIF(visitor_id,''), ip_hash))`;
    const today = `date(created_at,'+8 hours')=date('now','+8 hours')`;
    const [pendingUsers, allUsers, auditRecent, enquiries, pendingReviews, lowReviews,
      chatRecent, chatUnanswered, devReports, errors, events, bulletins, jobs, programs] = await Promise.all([
      rowsOf(env, `SELECT * FROM users WHERE status='menunggu' ORDER BY created_at,id LIMIT 50`),
      rowsOf(env, `SELECT * FROM users ORDER BY CASE status WHEN 'menunggu' THEN 0 WHEN 'aktif' THEN 1 WHEN 'jemputan' THEN 2 ELSE 3 END, role, email LIMIT 200`),
      rowsOf(env, `SELECT * FROM audit_log ORDER BY id DESC LIMIT 20`),
      rowsOf(env, `SELECT * FROM enquiries ORDER BY id DESC LIMIT 10`),
      rowsOf(env, `SELECT * FROM reviews WHERE status='pending' ORDER BY id DESC LIMIT 10`),
      rowsOf(env, `SELECT * FROM reviews WHERE rating<=2 ORDER BY id DESC LIMIT 10`),
      rowsOf(env, `SELECT question AS message,intent,created_at FROM chat_logs ORDER BY id DESC LIMIT 10`),
      rowsOf(env, `SELECT question AS message,intent,created_at FROM chat_logs WHERE intent='fallback' ORDER BY id DESC LIMIT 10`),
      rowsOf(env, `SELECT * FROM dev_reports ORDER BY id DESC LIMIT 10`),
      rowsOf(env, `SELECT * FROM error_logs ORDER BY id DESC LIMIT 10`),
      rowsOf(env, `SELECT * FROM events ORDER BY event_date DESC LIMIT 10`),
      rowsOf(env, `SELECT * FROM bulletins ORDER BY id DESC LIMIT 10`),
      rowsOf(env, `SELECT * FROM jobs ORDER BY id DESC LIMIT 10`),
      rowsOf(env, `SELECT * FROM programs ORDER BY title`),
    ]);
    return json({
      ok: true, uptime_seconds: Math.floor((Date.now() - STARTED) / 1000),
      gas_configured: !!env.MONITOR_GAS_URL, db_size_kb: 0,
      counts: {
        users_total: await cnt(`SELECT COUNT(*) AS n FROM users`),
        users_pending: await cnt(`SELECT COUNT(*) AS n FROM users WHERE status='menunggu'`),
        users_active: await cnt(`SELECT COUNT(*) AS n FROM users WHERE status='aktif' AND is_active=1`),
        users_rejected: await cnt(`SELECT COUNT(*) AS n FROM users WHERE status='ditolak'`),
        audit: await cnt(`SELECT COUNT(*) AS n FROM audit_log`),
        enquiries: await cnt(`SELECT COUNT(*) AS n FROM enquiries`),
        enquiries_new: await cnt(`SELECT COUNT(*) AS n FROM enquiries WHERE status='baru'`),
        reviews_pending: await cnt(`SELECT COUNT(*) AS n FROM reviews WHERE status='pending'`),
        reviews_approved: await cnt(`SELECT COUNT(*) AS n FROM reviews WHERE status='approved'`),
        reviews_low: lowReviews.length,
        chat: await cnt(`SELECT COUNT(*) AS n FROM chat_logs`),
        chat_unanswered: await cnt(`SELECT COUNT(*) AS n FROM chat_logs WHERE intent='fallback'`),
        dev_reports_new: await cnt(`SELECT COUNT(*) AS n FROM dev_reports WHERE status='baru'`),
        errors: await cnt(`SELECT COUNT(*) AS n FROM error_logs`),
        qa_dynamic: await cnt(`SELECT COUNT(*) AS n FROM qa_dynamic`),
        visits_total: await cnt(`SELECT COUNT(*) AS n FROM visits`),
        visits_today: await cnt(`SELECT COUNT(*) AS n FROM visits WHERE ${today}`),
        visits_unique_total: await cnt(`SELECT ${unique} AS n FROM visits`),
        visits_unique_today: await cnt(`SELECT ${unique} AS n FROM visits WHERE ${today}`),
        events: await cnt(`SELECT COUNT(*) AS n FROM events`),
        bulletins: await cnt(`SELECT COUNT(*) AS n FROM bulletins`),
        jobs: await cnt(`SELECT COUNT(*) AS n FROM jobs`),
        programs: programs.length,
      },
      enquiries, pending_reviews: pendingReviews, reviews_low: lowReviews,
      chat_recent: chatRecent, chat_unanswered: chatUnanswered,
      dev_reports: devReports, errors, events, bulletins, jobs, programs,
      pending_users: pendingUsers.map(u => pub(u, true)),
      audit_recent: auditRecent,
    }, 200, origin);
  }

  if (p === "/api/admin/devinfo" && request.method === "GET") {
    const tables = {};
    for (const t of ["users", "sessions", "invite_tokens", "audit_log", "visits", "chat_logs",
      "feedback", "enquiries", "reviews", "bulletins", "events", "jobs", "programs", "qa_dynamic", "error_logs"])
      tables[t] = await cnt(`SELECT COUNT(*) AS n FROM ${t}`);
    return json({ ok: true,
      system: { platform: "Cloudflare Workers", uptime_seconds: Math.floor((Date.now() - STARTED) / 1000) },
      env: { admin_password_set: !!adminPassword(env), google_configured: !!googleClientId(env),
             gas_configured: !!env.MONITOR_GAS_URL },
      database: { tables } }, 200, origin);
  }

  if (p === "/api/admin/users" && request.method === "GET")
    return json((await rowsOf(env, `SELECT * FROM users ORDER BY CASE status WHEN 'menunggu' THEN 0 WHEN 'aktif' THEN 1 WHEN 'jemputan' THEN 2 ELSE 3 END, role, email LIMIT 200`))
      .map(u => pub(u, true)), 200, origin);
  if (p === "/api/admin/audit" && request.method === "GET")
    return json(await rowsOf(env, `SELECT * FROM audit_log ORDER BY id DESC LIMIT 100`), 200, origin);
  if (request.method !== "POST") return json({ error: "not found" }, 404, origin);

  if (p === "/api/admin/users") {
    const email = String(body.email || "").trim().toLowerCase();
    const name = String(body.name || "").trim().slice(0, 120);
    const role = ROLES.includes(body.role) ? body.role : "guru";
    if (!EMAIL_RE.test(email) || !name) return json({ error: "emel/nama tidak sah" }, 400, origin);
    if (String(body.password || "").length < 8) return json({ error: "password minimum 8 aksara" }, 400, origin);
    if ((await firstOf(env, `SELECT id FROM users WHERE email=?`, email)).id) return json({ error: "emel telah digunakan" }, 400, origin);
    const salt = randomHex(16);
    const hash = await hashPassword(String(body.password), salt);
    const r = await env.DB.prepare(
      `INSERT INTO users(email,name,role,requested_role,status,source,password_hash,salt,iterations,approved_by,approved_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(email, name, role, role, "aktif", "admin", hash, salt, 100000, actorEmail, nowSql()).run();
    const u = { id: r.meta?.last_row_id, email, name, role, requested_role: role, source: "admin" };
    await audit(env, actorId, actorEmail, u.id, email, "create_user", `peranan=${role} status=aktif`, country);
    mirrorUser(env, ctx, u, "aktif");
    return json({ ok: true, id: u.id }, 201, origin);
  }

  if (p === "/api/admin/users/invite") {
    const email = String(body.email || "").trim().toLowerCase();
    const name = String(body.name || "").trim().slice(0, 120);
    const role = SELF_ROLES.includes(body.role) ? body.role : "ibu_bapa";
    if (!EMAIL_RE.test(email) || !name) return json({ error: "emel/nama tidak sah" }, 400, origin);
    if ((await firstOf(env, `SELECT id FROM users WHERE email=?`, email)).id) return json({ error: "emel telah digunakan" }, 400, origin);
    const salt = randomHex(16);
    const hash = await hashPassword(randomHex(32), salt);
    const r = await env.DB.prepare(
      `INSERT INTO users(email,name,role,requested_role,status,source,password_hash,salt,iterations)
       VALUES (?,?,?,?,?,?,?,?,?)`)
      .bind(email, name, role, role, "jemputan", "jemputan", hash, salt, 100000).run();
    const uid = r.meta?.last_row_id;
    const raw = randomHex(32);
    await env.DB.prepare(`INSERT INTO invite_tokens(token_hash,user_id,expires_at) VALUES (?,?,?)`)
      .bind(await sha256Hex(raw), uid, futureSql(7)).run();
    await audit(env, actorId, actorEmail, uid, email, "invite_create", `peranan=${role} tamat 7 hari`, country);
    mirrorUser(env, ctx, { id: uid, email, name, role, requested_role: role, source: "jemputan" }, "jemputan");
    return json({ ok: true, id: uid, invite_token: raw, invite_path: `/daftar.html?invite=${raw}` }, 201, origin);
  }

  if (p === "/api/admin/users/approve") {
    const u = await getUser(body.id);
    if (!u.id) return json({ error: "pengguna tiada" }, 404, origin);
    const role = ROLES.includes(body.role) ? body.role : (u.role || u.requested_role);
    await env.DB.prepare(`UPDATE users SET status='aktif',role=?,is_active=1,approved_by=?,approved_at=?,
      reject_reason='',updated_at=? WHERE id=?`).bind(role, actorEmail, nowSql(), nowSql(), u.id).run();
    await audit(env, actorId, actorEmail, u.id, u.email, "approve",
      `peranan_akhir=${role} sumber=${u.source}`, country);
    mirrorUser(env, ctx, { ...u, role }, "aktif");
    return json({ ok: true }, 200, origin);
  }

  if (p === "/api/admin/users/reject") {
    const u = await getUser(body.id);
    if (!u.id) return json({ error: "pengguna tiada" }, 404, origin);
    const reason = String(body.reason || "").slice(0, 200);
    await env.DB.prepare(`UPDATE users SET status='ditolak',reject_reason=?,updated_at=? WHERE id=?`)
      .bind(reason, nowSql(), u.id).run();
    await env.DB.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(u.id).run();
    await audit(env, actorId, actorEmail, u.id, u.email, "reject", reason, country);
    mirrorUser(env, ctx, u, "ditolak");
    return json({ ok: true }, 200, origin);
  }

  if (p === "/api/admin/users/status") {
    const u = await getUser(body.id);
    if (!u.id) return json({ error: "pengguna tiada" }, 404, origin);
    const active = (body.is_active === false || body.is_active === 0 || body.is_active === "0") ? 0 : 1;
    await env.DB.prepare(`UPDATE users SET is_active=?,updated_at=? WHERE id=?`).bind(active, nowSql(), u.id).run();
    if (!active) await env.DB.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(u.id).run();
    await audit(env, actorId, actorEmail, u.id, u.email, active ? "activate" : "deactivate", "", country);
    return json({ ok: true }, 200, origin);
  }

  if (p === "/api/admin/users/reset") {
    const u = await getUser(body.id);
    if (!u.id) return json({ error: "pengguna tiada" }, 404, origin);
    const temp = "Bestari-" + randomHex(4);
    const salt = randomHex(16);
    const hash = await hashPassword(temp, salt);
    await env.DB.prepare(`UPDATE users SET password_hash=?,salt=?,iterations=100000,must_change=1,updated_at=? WHERE id=?`)
      .bind(hash, salt, nowSql(), u.id).run();
    await env.DB.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(u.id).run();
    await audit(env, actorId, actorEmail, u.id, u.email, "reset_password",
      "password sementara dikeluarkan (must_change=1)", country);
    return json({ ok: true, temp_password: temp }, 200, origin);
  }

  if (p === "/api/admin/review") {
    if (!["approve", "reject"].includes(body.action) || !body.id)
      return json({ error: "id/action tidak sah" }, 400, origin);
    await env.DB.prepare(`UPDATE reviews SET status=? WHERE id=?`)
      .bind(body.action === "approve" ? "approved" : "rejected", Number(body.id)).run();
    return json({ ok: true }, 200, origin);
  }

  if (p === "/api/admin/enquiry") {
    if (!body.id) return json({ error: "id diperlukan" }, 400, origin);
    await env.DB.prepare(`UPDATE enquiries SET status=? WHERE id=?`)
      .bind(String(body.status || "dihubungi").slice(0, 40), Number(body.id)).run();
    return json({ ok: true }, 200, origin);
  }

  if (p === "/api/admin/qa") {
    const q = String(body.question || "").trim();
    const a = String(body.answer || "").trim();
    if (!q || !a) return json({ error: "soalan & jawapan diperlukan" }, 400, origin);
    const r = await env.DB.prepare(`INSERT INTO qa_dynamic(question,keywords,answer,category) VALUES (?,?,?,?)`)
      .bind(q.slice(0, 300), String(body.keywords || "").slice(0, 300), a.slice(0, 2000),
        String(body.category || "").slice(0, 80)).run();
    gasReport(env, ctx, "soalan", { soalan: q, kata_kunci: String(body.keywords || ""), jawapan: a });
    return json({ ok: true, id: r.meta?.last_row_id }, 201, origin);
  }

  if (p === "/api/admin/event") {
    const t = String(body.title || "").trim();
    if (!t) return json({ error: "tajuk diperlukan" }, 400, origin);
    const row = [t.slice(0, 200), String(body.date || "").slice(0, 10), String(body.time || "").slice(0, 60),
      String(body.branch || "").slice(0, 120), String(body.audience || "umum").slice(0, 40),
      String(body.description || "").slice(0, 1000)];
    const r = await env.DB.prepare(`INSERT INTO events(title,event_date,time_text,branch,audience,description)
      VALUES (?,?,?,?,?,?)`).bind(...row).run();
    gasReport(env, ctx, "event", { tajuk: row[0], tarikh: row[1], masa: row[2],
      cawangan: row[3], audien: row[4], keterangan: row[5] });
    return json({ ok: true, id: r.meta?.last_row_id }, 201, origin);
  }

  if (p === "/api/admin/bulletin") {
    const t = String(body.title || "").trim();
    if (!t) return json({ error: "tajuk diperlukan" }, 400, origin);
    const pinned = body.pinned ? 1 : 0;
    const audience = String(body.audience || "umum").slice(0, 40);
    let template = String(body.template || "").trim().toLowerCase();
    if (!["penting", "umum", "ibu_bapa", "guru", "event"].includes(template))
      template = pinned ? "penting" : audience === "guru" ? "guru" : audience === "ibu_bapa" ? "ibu_bapa" : "umum";
    const row = [t.slice(0, 200), String(body.body || "").slice(0, 2000), audience, pinned, template];
    const r = await env.DB.prepare(`INSERT INTO bulletins(title,body,audience,pinned,template)
      VALUES (?,?,?,?,?)`).bind(...row).run();
    gasReport(env, ctx, "buletin", { tajuk: row[0], isi: row[1], audien: row[2], penting: row[3], template: row[4] });
    return json({ ok: true, id: r.meta?.last_row_id }, 201, origin);
  }

  if (p === "/api/admin/job") {
    const t = String(body.title || "").trim();
    if (!t) return json({ error: "tajuk jawatan diperlukan" }, 400, origin);
    const row = [t.slice(0, 200), String(body.branch || "").slice(0, 120), String(body.type || "").slice(0, 80),
      String(body.description || "").slice(0, 2000), String(body.closing_date || "").slice(0, 10)];
    const r = await env.DB.prepare(`INSERT INTO jobs(title,branch,employment_type,description,closing_date)
      VALUES (?,?,?,?,?)`).bind(...row).run();
    gasReport(env, ctx, "jawatan", { jawatan: row[0], cawangan: row[1], jenis: row[2],
      keterangan: row[3], tarikh_tutup: row[4] });
    return json({ ok: true, id: r.meta?.last_row_id }, 201, origin);
  }

  if (p === "/api/admin/program") {
    const title = String(body.title || "").trim();
    if (!title) return json({ error: "tajuk program diperlukan" }, 400, origin);
    const pid = String(body.id || "").trim().toLowerCase() || title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const points = String(body.points || "").split(/[\r\n]+/).map(x => x.trim()).filter(Boolean).slice(0, 12);
    const color = String(body.color || "blue").slice(0, 20);
    const age = String(body.age || "").slice(0, 80);
    await env.DB.prepare(`INSERT OR REPLACE INTO programs VALUES (?,?,?,?,?)`)
      .bind(pid.slice(0, 60), title.slice(0, 200), age, color, JSON.stringify(points)).run();
    gasReport(env, ctx, "program", { id: pid, tajuk: title, umur: age, warna: color, points });
    return json({ ok: true, id: pid }, 201, origin);
  }

  if (p === "/api/admin/dev-report") {
    const t = String(body.title || "").trim();
    if (!t) return json({ error: "tajuk laporan diperlukan" }, 400, origin);
    const category = ["Masalah pada laman web", "Ciri baharu dicadangkan", "Pembetulan maklumat", "Lain-lain"]
      .includes(body.category) ? body.category : "Lain-lain";
    const priority = ["Rendah", "Sederhana", "Tinggi"].includes(body.priority) ? body.priority : "Sederhana";
    const r = await env.DB.prepare(`INSERT INTO dev_reports(category,title,body,priority,reporter)
      VALUES (?,?,?,?,?)`).bind(category, t.slice(0, 200), String(body.body || "").slice(0, 3000),
      priority, sess ? sess.name || sess.email : "Admin").run();
    gasReport(env, ctx, "laporan_dev", { jenis: category, tajuk: t.slice(0, 200),
      penerangan: String(body.body || "").slice(0, 3000), keutamaan: priority, pelapor: actorEmail });
    return json({ ok: true, id: r.meta?.last_row_id }, 201, origin);
  }

  if (p === "/api/admin/delete") {
    const table = body.table;
    const rid = body.id;
    if (!["events", "bulletins", "jobs", "reviews", "qa_dynamic", "programs"].includes(table) || !rid)
      return json({ error: "table/id tidak sah" }, 400, origin);
    const val = /^\d+$/.test(String(rid)) ? Number(rid) : String(rid);
    await env.DB.prepare(`DELETE FROM ${table} WHERE id=?`).bind(val).run();
    return json({ ok: true }, 200, origin);
  }

  return json({ error: "not found" }, 404, origin);
}

// ------------------------------------------------------------------- gred ---
async function handleGrade(env, origin) {
  await ensureSchema(env);
  const checks = [];
  const add = (name, ok, detail, w) => checks.push({ category: "Sistem", name, ok: !!ok, detail, weight: w });
  const pass = adminPassword(env);
  add("Password admin bootstrap", !!pass, pass ? "secret Worker ditetapkan" : "wrangler secret put ADMIN_PASSWORD", 20);
  add("Google Client ID", !!googleClientId(env), googleClientId(env) ? "vars GOOGLE_CLIENT_ID_PUBLIC" : "belum ditetapkan", 15);
  add("Binding D1", !!env.DB, env.DB ? "D1 aktif" : "binding DB tiada", 20);
  add("GAS cermin laporan (pilihan)", !!env.MONITOR_GAS_URL, env.MONITOR_GAS_URL ? "aktif" : "pilihan — sistem tetap jalan", 10);
  const admins = env.DB ? (await firstOf(env, `SELECT COUNT(*) AS n FROM users WHERE role='admin' AND status='aktif'`)).n || 0 : 0;
  add("Ada sekurang-kurangnya 1 admin aktif", admins > 0, `${admins} admin aktif`, 20);
  const data = await fetchJson(env.BESTARI_DATA_URL || `${PAGES_BASE}/data/branches.json`);
  add("Data cawangan/program", !!data?.branches?.length, `${data?.branches?.length || 0} cawangan`, 10);
  add("Chat peraturan (tanpa API berbayar)", true, "percuma — guna data D1/JSON", 5);
  const score = Math.round(100 * checks.filter(c => c.ok).reduce((s, c) => s + c.weight, 0) /
    checks.reduce((s, c) => s + c.weight, 0));
  const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 45 ? "D" : "F";
  return json({ score, grade, checks }, 200, origin);
}

// ------------------------------------------------------------------ router ---
export default {
  async fetch(request, env, ctx) {
    const origin = env.ALLOWED_ORIGIN || "https://perisian-kreatif.github.io";
    const url = new URL(request.url);
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Admin-Token, Authorization",
      } });
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/api/health"))
      return json({ ok: true, service: "bestari", version: "3.0",
        started_at: new Date(STARTED).toISOString(),
        uptime_seconds: Math.floor((Date.now() - STARTED) / 1000),
        auth: true, gas_configured: !!env.MONITOR_GAS_URL }, 200, origin);
    if (request.method === "GET" && url.pathname === "/api/grade") return handleGrade(env, origin);
    if (request.method === "GET" && url.pathname === "/api/stats") return handleStats(env, origin);
    if (url.pathname.startsWith("/api/auth/")) return handleAuth(request, env, origin, url, ctx);
    if (url.pathname.startsWith("/api/admin/")) return handleAdmin(request, env, origin, url, ctx);
    if (request.method === "POST" && url.pathname === "/api/chat") return handleChat(request, env, origin, ctx);
    const pub = await handlePublic(request, env, origin, url, ctx);
    if (pub) return pub;
    return json({ error: "not found" }, 404, origin);
  },
};
