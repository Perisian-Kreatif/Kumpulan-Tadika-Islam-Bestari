/**
 * Chatbot Bestari di Cloudflare Worker.
 * Model: NVIDIA (OpenAI-compatible) — kunci HANYA sebagai Worker secret:
 *   wrangler secret put NVIDIA_API_KEY
 * Model & URL data boleh diubah via wrangler.toml [vars] / dashboard.
 */
const WORKER_STARTED = Date.now();
const MODEL_DEFAULT = "qwen/qwen4-35b-a3b"; // Qwen 4 — model lalai chatbot
// Jika model utama tamat hayat/tidak tersedia (410/404), Worker cuba model lain (termasuk vision).
const MODEL_FALLBACKS = ["qwen/qwen3-32b", "qwen/qwen2.5-vl-32b-instruct",
  "meta/llama-4-scout-17b-16e-instruct", "microsoft/phi-4-multimodal-instruct"];

const PAGES_BASE = "https://perisian-kreatif.github.io/Kumpulan-Tadika-Islam-Bestari";

const json = (obj, status = 200, origin = "*") => new Response(JSON.stringify(obj), {
  status,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  },
});

// ---- Penjejakan trafik sebenar (edge Cloudflare) ----
// IP daripada CF-Connecting-IP (tidak boleh dipalsukan pengunjung melalui edge),
// disimpan sebagai hash harian. Bot ditapis: verified bot Cloudflare atau skor rendah.
let schemaReady = false;
async function ensureSchema(env) {
  if (!env.DB) return false;
  if (schemaReady) return true;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS visits(
    id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT, visitor_id TEXT, ip_hash TEXT,
    country TEXT, city TEXT, region TEXT, colo TEXT, bot_score INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_visits_day ON visits(created_at)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS chat_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT, answer TEXT, model TEXT, has_image INTEGER DEFAULT 0, country TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY AUTOINCREMENT,
    rating TEXT, question TEXT, answer TEXT, country TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS dev_reports(id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT,
    title TEXT, body TEXT, priority TEXT DEFAULT 'sederhana', reporter TEXT, status TEXT DEFAULT 'baru',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS enquiries(id INTEGER PRIMARY KEY AUTOINCREMENT, parent TEXT,
    phone TEXT, age TEXT, branch TEXT, note TEXT, status TEXT DEFAULT 'baru', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT,
    branch TEXT, rating INTEGER, text TEXT, status TEXT DEFAULT 'pending', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS bulletins(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT,
    body TEXT, audience TEXT DEFAULT 'umum', pinned INTEGER DEFAULT 0, template TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT,
    event_date TEXT, time_text TEXT, branch TEXT, audience TEXT, description TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT,
    branch TEXT, employment_type TEXT, description TEXT, closing_date TEXT, active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS programs(id TEXT PRIMARY KEY, title TEXT, age TEXT, color TEXT, points TEXT)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS qa_dynamic(id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT,
    keywords TEXT, answer TEXT, category TEXT DEFAULT '', active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE,
    name TEXT, role TEXT DEFAULT 'guru', password_hash TEXT, salt TEXT, iterations INTEGER DEFAULT 100000,
    phone TEXT DEFAULT '', avatar TEXT DEFAULT '',
    is_active INTEGER DEFAULT 1, last_login_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  const userCols = (await env.DB.prepare(`PRAGMA table_info(users)`).all()).results || [];
  if (!userCols.some(c => c.name === "phone")) await env.DB.prepare(`ALTER TABLE users ADD COLUMN phone TEXT DEFAULT ''`).run();
  if (!userCols.some(c => c.name === "avatar")) await env.DB.prepare(`ALTER TABLE users ADD COLUMN avatar TEXT DEFAULT ''`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER,
    expires_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`).run();
  const chatCols = (await env.DB.prepare(`PRAGMA table_info(chat_logs)`).all()).results || [];
  if (!chatCols.some(c => c.name === "intent")) await env.DB.prepare(`ALTER TABLE chat_logs ADD COLUMN intent TEXT DEFAULT ''`).run();
  schemaReady = true;
  return true;
}
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function botVerdict(request) {
  const ua = (request.headers.get("User-Agent") || "").toLowerCase();
  const cf = request.cf || {};
  const score = cf.botManagement?.score;
  if (cf.botManagement?.verifiedBot === true) return "verified_bot";
  if (typeof score === "number" && score < 30) return "low_bot_score";
  if (/bot|crawler|spider|headless|curl|wget|python-requests|okhttp|go-http-client/.test(ua)) return "ua_bot";
  return null;
}
// Hantar salinan rekod ke GAS monitor khas (Sheets) — latar belakang, tidak ganggu pengguna.
function gasReport(env, ctx, kind, payload) {
  if (!env.MONITOR_GAS_URL) return;
  const body = JSON.stringify({ kind, secret: env.MONITOR_GAS_SECRET || "", payload });
  const p = fetch(env.MONITOR_GAS_URL, {
    method: "POST", headers: { "Content-Type": "application/json" }, body,
  }).then(async r => { if (!r.ok) console.error("gasReport gagal:", kind, r.status, (await r.text()).slice(0, 200)); })
    .catch(e => console.error("gasReport ralat:", kind, String(e).slice(0, 160)));
  if (ctx?.waitUntil) ctx.waitUntil(p);
}

async function handleTrack(request, env, origin, ctx) {
  if (!(await ensureSchema(env))) return json({ counted: false, reason: "db_not_configured" }, 200, origin);
  const bot = botVerdict(request);
  if (bot) return json({ counted: false, reason: bot }, 200, origin);
  let body = {};
  try { body = await request.json(); } catch { /* laluan default */ }
  const cf = request.cf || {};
  const ip = request.headers.get("CF-Connecting-IP") || (request.headers.get("X-Forwarded-For") || "").split(",")[0].trim();
  const dayMY = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
  const ipHash = ip ? await sha256Hex(`${ip}|${dayMY}|bestari`) : "";
  const visitorId = /^[a-zA-Z0-9-]{8,80}$/.test(body.visitor_id || "") ? String(body.visitor_id) : "";
  await env.DB.prepare(`INSERT INTO visits(path,visitor_id,ip_hash,country,city,region,colo,bot_score)
    VALUES (?,?,?,?,?,?,?,?)`)
    .bind(String(body.path || "/").slice(0, 200), visitorId, ipHash,
      cf.country || "", cf.city || "", cf.region || "", cf.colo || "",
      typeof cf.botManagement?.score === "number" ? cf.botManagement.score : null)
    .run();
  gasReport(env, ctx, "pelawat", {
    path: String(body.path || "/").slice(0, 200), visitor_id: visitorId, ip_hash: ipHash,
    country: cf.country || "", city: cf.city || "", region: cf.region || "",
    bot_score: typeof cf.botManagement?.score === "number" ? cf.botManagement.score : "",
    user_agent: (request.headers.get("User-Agent") || "").slice(0, 200),
  });
  return json({ counted: true, country: cf.country || "" }, 200, origin);
}
async function handleStats(env, origin) {
  const zeros = { visitors_today: 0, visitors_total: 0, pageviews_today: 0, pageviews_total: 0, top_countries: [], configured: false };
  if (!(await ensureSchema(env))) return json(zeros, 200, origin);
  const unique = `COUNT(DISTINCT COALESCE(NULLIF(visitor_id,''), ip_hash))`;
  const todayCond = `date(created_at,'+8 hours') = date('now','+8 hours')`;
  const q = async sql => env.DB.prepare(sql).first();
  const [ut, ua, pt, pa, countries] = await Promise.all([
    q(`SELECT ${unique} AS n FROM visits WHERE ${todayCond}`),
    q(`SELECT ${unique} AS n FROM visits`),
    q(`SELECT COUNT(*) AS n FROM visits WHERE ${todayCond}`),
    q(`SELECT COUNT(*) AS n FROM visits`),
    env.DB.prepare(`SELECT country, COUNT(*) AS count FROM visits WHERE country != '' GROUP BY country ORDER BY count DESC LIMIT 5`).all(),
  ]);
  return json({
    visitors_today: ut?.n || 0, visitors_total: ua?.n || 0,
    pageviews_today: pt?.n || 0, pageviews_total: pa?.n || 0,
    top_countries: countries.results || [], configured: true,
  }, 200, origin);
}

async function fetchJson(url) {
  try {
    const r = await fetch(url, { cf: { cacheTtl: 300 } });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

const WEATHER_CODES = { 0: "cerah", 1: "cerah berawan", 2: "berawan", 3: "mendung", 45: "kabus", 48: "kabus beku",
  51: "gerimis", 53: "gerimis", 55: "gerimis lebat", 56: "gerimis beku", 57: "gerimis beku lebat",
  61: "hujan ringan", 63: "hujan sederhana", 65: "hujan lebat", 66: "hujan beku", 67: "hujan beku lebat",
  71: "salji ringan", 73: "salji", 75: "salji lebat", 77: "butiran salji", 80: "hujan renyai", 81: "hujan sederhana",
  82: "hujan lebat", 85: "salji berbutir", 86: "salji berbutir lebat", 95: "ribut petir", 96: "ribut petir dengan hujan batu", 99: "ribut petir dengan hujan batu lebat" };
const KNOWN_PLACES = [
  ["kuala lumpur", 3.139, 101.687], ["shah alam", 3.073, 101.518], ["putrajaya", 2.926, 101.696],
  ["banting", 2.817, 101.502], ["telok panglima garang", 2.92, 101.45], ["kuala langat", 2.999, 101.45],
  ["klang", 3.045, 101.445], ["sepang", 2.759, 101.709], ["cyberjaya", 2.922, 101.651],
];

async function weatherContext(message) {
  const m = message.toLowerCase();
  let name = "Kuala Langat", lat = 2.999, lon = 101.45;
  const known = KNOWN_PLACES.find(([n]) => m.includes(n));
  if (known) { [name, lat, lon] = known; }
  else {
    const query = message.replace(/cuaca|weather|forecast|ramalan|hari ini|esok|semak|check|di|kat|today|tomorrow/gi, "").trim();
    if (query.length >= 3) {
      const geo = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.slice(0, 60))}&count=1&language=ms`);
      const hit = geo?.results?.[0];
      if (hit) { name = `${hit.name}${hit.country ? ", " + hit.country : ""}`; lat = hit.latitude; lon = hit.longitude; }
    }
  }
  const wx = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=Asia%2FKuala_Lumpur`);
  if (!wx?.current) return "";
  const c = wx.current;
  const days = (wx.daily?.time || []).map((d, i) =>
    `${d}: ${WEATHER_CODES[wx.daily.weather_code[i]] || "tidak diketahui"}, ${wx.daily.temperature_2m_min[i]}–${wx.daily.temperature_2m_max[i]}°C, kebarangkalian hujan ${wx.daily.precipitation_probability_max?.[i] ?? "?"}%`).join("; ");
  return `CUACA di ${name} sekarang: ${c.temperature_2m}°C, ${WEATHER_CODES[c.weather_code] || "tidak diketahui"}, kelembapan ${c.relative_humidity_2m}%, angin ${c.wind_speed_10m} km/j. Ramalan: ${days}`;
}

async function buildContext(env) {
  const dataUrl = env.BESTARI_DATA_URL || `${PAGES_BASE}/data/branches.json`;
  const eventsUrl = env.BESTARI_EVENTS_URL || `${PAGES_BASE}/static-api/events.json`;
  const bulletinsUrl = env.BESTARI_BULLETINS_URL || `${PAGES_BASE}/static-api/bulletins.json`;
  const jobsUrl = env.BESTARI_JOBS_URL || `${PAGES_BASE}/static-api/jobs.json`;
  const [data, events, bulletins, jobs] = await Promise.all([
    fetchJson(dataUrl), fetchJson(eventsUrl), fetchJson(bulletinsUrl), fetchJson(jobsUrl),
  ]);
  const parts = [];
  if (data?.branches) parts.push("CAWANGAN:\n" + data.branches.map(b =>
    `- ${b.name} | ${b.address} | Jenis: ${(b.types || []).join(",")} | Pendaftaran: ${b.reg || "tiada rekod"} | Sejak ${b.since}${b.phone ? " | Telefon: " + b.phone : ""}`).join("\n"));
  if (data?.programs) parts.push("PROGRAM:\n" + data.programs.map(p =>
    `- ${p.title} (${p.age}): ${(p.points || []).join("; ")}`).join("\n"));
  const today = new Date().toISOString().slice(0, 10);
  const ev = (Array.isArray(events) ? events : events?.events || [])
    .filter(e => !e.event_date || e.event_date >= today).slice(0, 5);
  if (ev.length) parts.push("EVENT AKAN DATANG:\n" + ev.map(e =>
    `- ${e.event_date || ""} ${e.time_text || ""} — ${e.title} (${e.branch || "semua cawangan"})`).join("\n"));
  const bu = (Array.isArray(bulletins) ? bulletins : []).slice(0, 5);
  if (bu.length) parts.push("BULETIN TERKINI:\n" + bu.map(b => `- [${b.audience || "umum"}] ${b.title}`).join("\n"));
  const jb = (Array.isArray(jobs) ? jobs : []).slice(0, 5);
  if (jb.length) parts.push("JAWATAN KOSONG:\n" + jb.map(j => `- ${j.title} (${j.branch || ""}) tutup ${j.closing_date || "terbuka"}`).join("\n"));
  return parts.join("\n\n").slice(0, 7000);
}

const FALLBACK = "Maaf, pembantu AI tidak dapat dihubungi sekarang. Sila cuba lagi, atau isi borang “Tanya pendaftaran” di laman ini.";
const SUGGESTIONS = ["Senaraikan cawangan", "Cara mendaftar", "Event semasa"];

async function handleFeedback(request, env, origin, ctx) {
  if (!(await ensureSchema(env))) return json({ ok: false, reason: "db_not_configured" }, 200, origin);
  let body = {};
  try { body = await request.json(); } catch { return json({ ok: false, error: "JSON tidak sah" }, 400, origin); }
  const rating = body.rating === "down" ? "down" : "up";
  const question = String(body.question || "").slice(0, 500);
  const answer = String(body.answer || "").slice(0, 2000);
  const country = request.cf?.country || "";
  await env.DB.prepare(`INSERT INTO feedback(rating,question,answer,country) VALUES (?,?,?,?)`)
    .bind(rating, question, answer, country).run();
  gasReport(env, ctx, "feedback", { rating, question, answer, country });
  return json({ ok: true }, 200, origin);
}

// ---- API awam & admin di D1 (sumber utama production; Sheets kekal sebagai cermin laporan) ----
const loginFails = {};
const rowsOf = async (env, sql, ...bind) => (await env.DB.prepare(sql).bind(...bind).all()).results || [];
const firstOf = async (env, sql, ...bind) => (await env.DB.prepare(sql).bind(...bind).first()) || {};
async function seedPrograms(env) {
  if ((await firstOf(env, `SELECT COUNT(*) AS n FROM programs`)).n) return;
  const d = await fetchJson(env.BESTARI_DATA_URL || `${PAGES_BASE}/data/branches.json`);
  for (const p of d?.programs || []) {
    await env.DB.prepare(`INSERT OR IGNORE INTO programs VALUES (?,?,?,?,?)`)
      .bind(p.id, p.title, p.age, p.color, JSON.stringify(p.points || [])).run().catch(() => {});
  }
}
// ---- Akaun pengguna (hash PBKDF2 + sesi token) ----
async function hashPassword(password, saltHex, iterations = 100000) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: enc.encode(saltHex), iterations, hash: "SHA-256" }, key, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function randomHex(bytes) {
  const a = new Uint8Array(bytes); crypto.getRandomValues(a);
  return [...a].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function sessionUser(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const row = await firstOf(env, `SELECT u.id,u.email,u.name,u.role,u.is_active,u.phone,u.avatar FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now')`, await sha256Hex(token));
  return row?.id && row.is_active ? row : null;
}
async function issueSession(env, user) {
  const token = randomHex(32);
  const expires = new Date(Date.now() + 7 * 86400000).toISOString().replace("T", " ").slice(0, 19);
  await env.DB.prepare(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)`)
    .bind(await sha256Hex(token), user.id, expires).run();
  await env.DB.prepare(`UPDATE users SET last_login_at=CURRENT_TIMESTAMP WHERE id=?`).bind(user.id).run();
  return token;
}

async function handleAuth(request, env, origin, url) {
  const p = url.pathname;
  if (!(await ensureSchema(env))) return json({ ok: false, error: "Pangkalan data belum dikonfigurasi." }, 503, origin);
  if (p === "/api/auth/login" && request.method === "POST") {
    const ip = "auth:" + (request.headers.get("CF-Connecting-IP") || "unknown");
    const now = Date.now();
    const fails = (loginFails[ip] || []).filter(t => now - t < 300000);
    loginFails[ip] = fails;
    if (fails.length >= 5) return json({ ok: false, error: "Terlalu banyak percubaan log masuk. Cuba lagi dalam 5 minit." }, 429, origin);
    let body = {}; try { body = await request.json(); } catch { return json({ ok: false, error: "JSON tidak sah" }, 400, origin); }
    const email = String(body.email || "").trim().toLowerCase();
    const user = email ? await firstOf(env, `SELECT * FROM users WHERE email=?`, email) : null;
    let valid = false;
    if (user?.is_active) {
      const candidate = await hashPassword(String(body.password || ""), user.salt, user.iterations || 100000);
      valid = candidate.length === (user.password_hash || "").length &&
        [...candidate].reduce((acc, ch, i) => acc | (ch.charCodeAt(0) ^ user.password_hash.charCodeAt(i)), 0) === 0;
    }
    if (!valid) { fails.push(now); return json({ ok: false, error: "emel / password tidak betul" }, 401, origin); }
    delete loginFails[ip];
    const token = await issueSession(env, user);
    return json({ ok: true, token, user: { id: user.id, email: user.email, name: user.name, role: user.role } }, 200, origin);
  }
  if (p === "/api/auth/google" && request.method === "POST") {
    const googleClientId = env.GOOGLE_CLIENT_ID_PUBLIC || env.GOOGLE_CLIENT_ID; // var awam diutamakan atas secret lama
    if (!googleClientId) return json({ ok: false, error: "Google Sign-In belum dikonfigurasi (GOOGLE_CLIENT_ID)." }, 503, origin);
    let body = {}; try { body = await request.json(); } catch { return json({ ok: false, error: "JSON tidak sah" }, 400, origin); }
    const credential = String(body.credential || "");
    if (!credential) return json({ ok: false, error: "credential tiada" }, 400, origin);
    const info = await fetchJson(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    const emailOk = info && info.aud === googleClientId && String(info.email_verified) === "true" && info.iss?.includes("accounts.google.com");
    if (!emailOk || !info.email) return json({ ok: false, error: "token Google tidak sah" }, 401, origin);
    const email = String(info.email).toLowerCase();
    let user = await firstOf(env, `SELECT * FROM users WHERE email=?`, email);
    if (!user) {
      const openRole = ["guru", "ibu_bapa"].includes(env.GOOGLE_OPEN_ROLE) ? env.GOOGLE_OPEN_ROLE : null;
      if (!openRole) return json({ ok: false, error: "Akaun Google ini belum didaftarkan — hubungi admin." }, 403, origin);
      const salt = randomHex(16);
      const hash = await hashPassword(randomHex(32), salt, 100000); // kata laluan rawak tidak diketahui sesiapa
      const r = await env.DB.prepare(`INSERT INTO users(email,name,role,password_hash,salt,iterations) VALUES (?,?,?,?,?,?)`)
        .bind(email, String(info.name || email).slice(0, 120), openRole, hash, salt, 100000).run();
      user = { id: r.meta?.last_row_id, email, name: String(info.name || email), role: openRole, is_active: 1 };
      gasReport(env, null, "pengguna", { nama: user.name, email, peranan: openRole, status: "aktif", negara: request.cf?.country || "" });
    }
    if (!user.is_active) return json({ ok: false, error: "akaun tidak aktif" }, 401, origin);
    const token = await issueSession(env, user);
    return json({ ok: true, token, user: { id: user.id, email: user.email, name: user.name, role: user.role } }, 200, origin);
  }
  if (p === "/api/auth/profile" && request.method === "POST") {
    const user = await sessionUser(request, env);
    if (!user) return json({ ok: false, error: "sesi tidak sah" }, 401, origin);
    let body = {}; try { body = await request.json(); } catch { return json({ ok: false, error: "JSON tidak sah" }, 400, origin); }
    const name = String(body.name || "").trim().slice(0, 120);
    const phone = String(body.phone || "").trim().slice(0, 20);
    if (!name) return json({ ok: false, error: "nama diperlukan" }, 400, origin);
    if (phone && !/^[+0-9][0-9\s-]{5,19}$/.test(phone)) return json({ ok: false, error: "no. telefon tidak sah" }, 400, origin);
    let avatar = user.avatar || "";
    if ("avatar" in body) {
      const a = String(body.avatar || "");
      if (a === "") avatar = "";
      else if (/^data:image\/(png|jpeg|jpg|webp);base64,/.test(a) && a.length < 400000) avatar = a;
      else return json({ ok: false, error: "gambar profil tidak sah atau terlalu besar" }, 400, origin);
    }
    await env.DB.prepare(`UPDATE users SET name=?,phone=?,avatar=? WHERE id=?`).bind(name, phone, avatar, user.id).run();
    return json({ ok: true, user: { ...user, name, phone, avatar } }, 200, origin);
  }
  if (p === "/api/auth/change-password" && request.method === "POST") {
    const session = await sessionUser(request, env);
    if (!session) return json({ ok: false, error: "sesi tidak sah" }, 401, origin);
    let body = {}; try { body = await request.json(); } catch { return json({ ok: false, error: "JSON tidak sah" }, 400, origin); }
    const full = await firstOf(env, `SELECT * FROM users WHERE id=?`, session.id);
    const newPw = String(body.new_password || "");
    if (newPw.length < 8) return json({ ok: false, error: "password baharu minimum 8 aksara" }, 400, origin);
    const candidate = await hashPassword(String(body.current_password || ""), full.salt, full.iterations || 100000);
    const valid = candidate.length === (full.password_hash || "").length &&
      [...candidate].reduce((acc, ch, i) => acc | (ch.charCodeAt(0) ^ full.password_hash.charCodeAt(i)), 0) === 0;
    if (!valid) return json({ ok: false, error: "password semasa tidak betul" }, 401, origin);
    const salt = randomHex(16);
    const hash = await hashPassword(newPw, salt, 100000);
    await env.DB.prepare(`UPDATE users SET password_hash=?,salt=?,iterations=100000 WHERE id=?`).bind(hash, salt, full.id).run();
    const auth = request.headers.get("Authorization") || "";
    const curHash = await sha256Hex(auth.startsWith("Bearer ") ? auth.slice(7).trim() : "");
    await env.DB.prepare(`DELETE FROM sessions WHERE user_id=? AND token_hash!=?`).bind(full.id, curHash).run();
    return json({ ok: true }, 200, origin);
  }
  if (p === "/api/auth/me" && request.method === "GET") {
    const user = await sessionUser(request, env);
    return user ? json({ ok: true, user }, 200, origin) : json({ ok: false, error: "sesi tidak sah" }, 401, origin);
  }
  if (p === "/api/auth/logout" && request.method === "POST") {
    const auth = request.headers.get("Authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (token) await env.DB.prepare(`DELETE FROM sessions WHERE token_hash=?`).bind(await sha256Hex(token)).run();
    return json({ ok: true }, 200, origin);
  }
  return json({ error: "not found" }, 404, origin);
}

async function handlePublic(request, env, origin, url, ctx) {
  const p = url.pathname;
  const dataUrl = env.BESTARI_DATA_URL || `${PAGES_BASE}/data/branches.json`;
  const todayMY = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
  if (request.method === "GET" && p === "/api/content") {
    const d = await fetchJson(dataUrl);
    return json({ branches: d?.branches || [], programs: d?.programs || [], quotes: d?.quotes || [], activities: d?.activities || [] }, 200, origin);
  }
  if (request.method === "GET" && p === "/api/branches") {
    const d = await fetchJson(dataUrl);
    return json(d?.branches || [], 200, origin);
  }
  if (request.method === "GET" && p === "/api/grade") {
    await ensureSchema(env);
    const checks = [];
    const add = (name, ok, detail, w) => checks.push({ category: "Sistem", name, ok: !!ok, detail, weight: w });
    add("Model AI dikonfigurasi", !!env.NVIDIA_API_KEY, env.NVIDIA_MODEL || MODEL_DEFAULT, 20);
    add("Password admin ditetapkan", !!env.ADMIN_PASSWORD, env.ADMIN_PASSWORD ? "secret Worker" : "jalankan wrangler secret put ADMIN_PASSWORD", 20);
    add("Pangkalan data D1", !!env.DB, env.DB ? "bestari-traffic" : "binding DB tiada", 20);
    add("GAS monitor laporan", !!env.MONITOR_GAS_URL, env.MONITOR_GAS_URL ? "aktif" : "belum diset (MONITOR_GAS_URL)", 10);
    const d = await fetchJson(dataUrl);
    add("Data cawangan/program", !!d?.branches?.length, `${d?.branches?.length || 0} cawangan`, 15);
    add("Utils trafik", true, "GET /api/stats", 5);
    const score = Math.round(100 * checks.filter(c => c.ok).reduce((s, c) => s + c.weight, 0) / checks.reduce((s, c) => s + c.weight, 0));
    const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 45 ? "D" : score >= 30 ? "E" : "F";
    return json({ score, grade, checks }, 200, origin);
  }
  if (request.method === "GET" && p === "/api/events") {
    await ensureSchema(env);
    const rows = await rowsOf(env, `SELECT * FROM events WHERE event_date='' OR event_date>=? ORDER BY event_date='' , event_date, id DESC LIMIT 12`, todayMY);
    if (rows.length) return json(rows, 200, origin);
    const s = await fetchJson(env.BESTARI_EVENTS_URL || `${PAGES_BASE}/static-api/events.json`);
    return json(Array.isArray(s) ? s : s?.events || [], 200, origin);
  }
  if (request.method === "GET" && p === "/api/bulletins") {
    await ensureSchema(env);
    const aud = url.searchParams.get("audience") || "";
    const rows = aud ? await rowsOf(env, `SELECT * FROM bulletins WHERE audience=? ORDER BY pinned DESC, id DESC LIMIT 20`, aud)
      : await rowsOf(env, `SELECT * FROM bulletins ORDER BY pinned DESC, id DESC LIMIT 20`);
    if (rows.length) return json(rows, 200, origin);
    const s = await fetchJson(env.BESTARI_BULLETINS_URL || `${PAGES_BASE}/static-api/bulletins.json`);
    return json(Array.isArray(s) ? s : s?.bulletins || [], 200, origin);
  }
  if (request.method === "GET" && p === "/api/jobs") {
    await ensureSchema(env);
    const rows = await rowsOf(env, `SELECT * FROM jobs WHERE active=1 AND (closing_date='' OR closing_date>=?) ORDER BY closing_date='', closing_date, id DESC`, todayMY);
    if (rows.length) return json(rows, 200, origin);
    const s = await fetchJson(env.BESTARI_JOBS_URL || `${PAGES_BASE}/static-api/jobs.json`);
    return json(Array.isArray(s) ? s : s?.jobs || [], 200, origin);
  }
  if (request.method === "GET" && p === "/api/reviews") {
    await ensureSchema(env);
    return json(await rowsOf(env, `SELECT id,name,branch,rating,text,created_at FROM reviews WHERE status='approved' ORDER BY id DESC LIMIT 20`), 200, origin);
  }
  if (request.method === "POST" && (p === "/api/enquiry" || p === "/api/review")) {
    if (!(await ensureSchema(env))) return json({ ok: false, error: "Pangkalan data belum dikonfigurasi." }, 503, origin);
    let body = {}; try { body = await request.json(); } catch { return json({ ok: false, error: "JSON tidak sah" }, 400, origin); }
    const country = request.cf?.country || "";
    if (p === "/api/enquiry") {
      const parent = String(body.parent || "").trim(), phone = String(body.phone || "").trim();
      if (!parent || !phone) return json({ ok: false, error: "Nama dan no. telefon diperlukan." }, 400, origin);
      const row = [parent.slice(0, 120), phone.slice(0, 30), String(body.age || "").slice(0, 40), String(body.branch || "").slice(0, 120), String(body.note || "").slice(0, 1000)];
      const r = await env.DB.prepare(`INSERT INTO enquiries(parent,phone,age,branch,note) VALUES (?,?,?,?,?)`).bind(...row).run();
      gasReport(env, ctx, "pendaftaran", { nama: row[0], telefon: row[1], umur_anak: row[2], cawangan: row[3], mesej: row[4], negara: country });
      return json({ ok: true, id: r.meta?.last_row_id, message: "Pertanyaan diterima. Pihak cawangan akan menghubungi anda." }, 201, origin);
    }
    const name = String(body.name || "").trim(), text = String(body.text || "").trim();
    if (!name || !text) return json({ ok: false, error: "Nama dan ulasan diperlukan." }, 400, origin);
    let rating = parseInt(body.rating || 5, 10); if (!Number.isFinite(rating)) rating = 5; rating = Math.max(1, Math.min(5, rating));
    const r = await env.DB.prepare(`INSERT INTO reviews(name,branch,rating,text) VALUES (?,?,?,?)`)
      .bind(name.slice(0, 120), String(body.branch || "").slice(0, 120), rating, text.slice(0, 1000)).run();
    gasReport(env, ctx, "ulasan", { nama: name.slice(0, 120), cawangan: String(body.branch || ""), rating, ulasan: text.slice(0, 1000), negara: country });
    return json({ ok: true, id: r.meta?.last_row_id, message: "Terima kasih! Ulasan anda menunggu kelulusan pengurusan." }, 201, origin);
  }
  return null;
}

async function handleAdmin(request, env, ctx, origin, url) {
  const p = url.pathname;
  if (p === "/api/admin/login" && request.method === "POST") {
    if (!env.ADMIN_PASSWORD) return json({ ok: false, error: "Password admin belum ditetapkan pada Worker (wrangler secret put ADMIN_PASSWORD)." }, 503, origin);
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const now = Date.now();
    const fails = (loginFails[ip] || []).filter(t => now - t < 300000);
    loginFails[ip] = fails;
    if (fails.length >= 5) return json({ ok: false, error: "Terlalu banyak percubaan log masuk. Cuba lagi dalam 5 minit." }, 429, origin);
    let body = {}; try { body = await request.json(); } catch {}
    const ok = String(body.password || "") === env.ADMIN_PASSWORD;
    if (ok) delete loginFails[ip]; else fails.push(now);
    return json({ ok, error: ok ? null : "password tidak betul" }, ok ? 200 : 401, origin);
  }
  const legacyOk = !!env.ADMIN_PASSWORD && request.headers.get("X-Admin-Token") === env.ADMIN_PASSWORD;
  const authUser = legacyOk ? null : await sessionUser(request, env);
  if (!legacyOk && authUser?.role !== "admin") return json({ error: "token admin tidak sah" }, 401, origin);
  await ensureSchema(env);
  await seedPrograms(env);
  let body = {};
  if (request.method === "POST") { try { body = await request.json(); } catch { return json({ error: "JSON tidak sah" }, 400, origin); } }
  const todayCond = `date(created_at,'+8 hours') = date('now','+8 hours')`;
  if (p === "/api/admin/status" && request.method === "GET") {
    const cnt = async sql => (await firstOf(env, sql)).n || 0;
    const uniq = `COUNT(DISTINCT COALESCE(NULLIF(visitor_id,''), ip_hash))`;
    const data = {
      ok: true, uptime_seconds: Math.floor((Date.now() - WORKER_STARTED) / 1000), gas_configured: !!env.MONITOR_GAS_URL, db_size_kb: 0,
      counts: {
        enquiries: await cnt(`SELECT COUNT(*) AS n FROM enquiries`),
        enquiries_new: await cnt(`SELECT COUNT(*) AS n FROM enquiries WHERE status='baru'`),
        reviews_pending: await cnt(`SELECT COUNT(*) AS n FROM reviews WHERE status='pending'`),
        reviews_approved: await cnt(`SELECT COUNT(*) AS n FROM reviews WHERE status='approved'`),
        reviews_low: await cnt(`SELECT COUNT(*) AS n FROM reviews WHERE rating<=2`),
        chat: await cnt(`SELECT COUNT(*) AS n FROM chat_logs`),
        chat_unanswered: await cnt(`SELECT COUNT(*) AS n FROM chat_logs WHERE intent='fallback'`),
        dev_reports_new: await cnt(`SELECT COUNT(*) AS n FROM dev_reports WHERE status='baru'`),
        errors: 0, qa_dynamic: await cnt(`SELECT COUNT(*) AS n FROM qa_dynamic`),
        visits_total: await cnt(`SELECT COUNT(*) AS n FROM visits`),
        visits_today: await cnt(`SELECT COUNT(*) AS n FROM visits WHERE ${todayCond}`),
        events: await cnt(`SELECT COUNT(*) AS n FROM events`), bulletins: await cnt(`SELECT COUNT(*) AS n FROM bulletins`),
        jobs: await cnt(`SELECT COUNT(*) AS n FROM jobs`), programs: await cnt(`SELECT COUNT(*) AS n FROM programs`),
      },
      enquiries: await rowsOf(env, `SELECT * FROM enquiries ORDER BY id DESC LIMIT 10`),
      pending_reviews: await rowsOf(env, `SELECT * FROM reviews WHERE status='pending' ORDER BY id DESC LIMIT 10`),
      reviews_low: await rowsOf(env, `SELECT * FROM reviews WHERE rating<=2 ORDER BY id DESC LIMIT 10`),
      errors: [],
      chat_recent: await rowsOf(env, `SELECT question AS message, intent, created_at FROM chat_logs ORDER BY id DESC LIMIT 10`),
      chat_unanswered: await rowsOf(env, `SELECT question AS message, intent, created_at FROM chat_logs WHERE intent='fallback' ORDER BY id DESC LIMIT 10`),
      dev_reports: await rowsOf(env, `SELECT * FROM dev_reports ORDER BY id DESC LIMIT 10`),
      events: await rowsOf(env, `SELECT * FROM events ORDER BY event_date DESC LIMIT 10`),
      bulletins: await rowsOf(env, `SELECT * FROM bulletins ORDER BY id DESC LIMIT 10`),
      jobs: await rowsOf(env, `SELECT * FROM jobs ORDER BY id DESC LIMIT 10`),
      programs: await rowsOf(env, `SELECT * FROM programs ORDER BY title`),
      visits_unique_today: await cnt(`SELECT ${uniq} AS n FROM visits WHERE ${todayCond}`),
      visits_unique_total: await cnt(`SELECT ${uniq} AS n FROM visits`),
    };
    return json(data, 200, origin);
  }
  if (p === "/api/admin/devinfo" && request.method === "GET") {
    const tables = {};
    for (const t of ["visits", "chat_logs", "feedback", "enquiries", "reviews", "bulletins", "events", "jobs", "programs", "qa_dynamic"]) {
      tables[t] = await cntFor(env, t);
    }
    async function cntFor(e, t) { return (await firstOf(e, `SELECT COUNT(*) AS n FROM ${t}`)).n || 0; }
    return json({ ok: true,
      system: { platform: "Cloudflare Workers", python: "—", pid: 0, uptime_seconds: 0, root: "bestari-chatbot.bestari-perisian-2027.workers.dev" },
      env: { ADMIN_PASSWORD: !!env.ADMIN_PASSWORD, NVIDIA_API_KEY: !!env.NVIDIA_API_KEY, MONITOR_GAS_URL: !!env.MONITOR_GAS_URL, MONITOR_GAS_SECRET: !!env.MONITOR_GAS_SECRET, MAIN_GAS_URL: !!env.MAIN_GAS_URL },
      database: { tables, size_kb: 0, log_kb: 0 },
      git: { branch: "cloudflare", head: "worker", remote: "workers.dev", dirty: 0 } }, 200, origin);
  }
  if (p === "/api/admin/users" && request.method === "GET") {
    return json(await rowsOf(env, `SELECT id,email,name,role,is_active,last_login_at,created_at FROM users ORDER BY role,email`), 200, origin);
  }
  if (request.method !== "POST") return json({ error: "not found" }, 404, origin);
  if (p === "/api/admin/users") {
    const email = String(body.email || "").trim().toLowerCase();
    const name = String(body.name || "").trim();
    const role = ["admin", "guru", "ibu_bapa"].includes(body.role) ? body.role : "guru";
    const password = String(body.password || "");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) return json({ error: "emel/nama tidak sah" }, 400, origin);
    if (password.length < 8) return json({ error: "password minimum 8 aksara" }, 400, origin);
    if (await firstOf(env, `SELECT id FROM users WHERE email=?`, email).then(r => r.id)) return json({ error: "emel telah digunakan" }, 400, origin);
    const salt = randomHex(16);
    const hash = await hashPassword(password, salt, 100000);
    const r = await env.DB.prepare(`INSERT INTO users(email,name,role,password_hash,salt,iterations) VALUES (?,?,?,?,?,?)`)
      .bind(email, name.slice(0, 120), role, hash, salt, 100000).run();
    gasReport(env, ctx, "pengguna", { nama: name, email, peranan: role, status: "aktif", negara: request.cf?.country || "" });
    return json({ ok: true, id: r.meta?.last_row_id }, 201, origin);
  }
  if (p === "/api/admin/users/status") {
    if (!body.id) return json({ error: "id diperlukan" }, 400, origin);
    const active = body.is_active === false || body.is_active === 0 ? 0 : 1;
    await env.DB.prepare(`UPDATE users SET is_active=? WHERE id=?`).bind(active, Number(body.id)).run();
    if (!active) await env.DB.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(Number(body.id)).run();
    return json({ ok: true }, 200, origin);
  }
  if (p === "/api/admin/users/reset") {
    if (!body.id) return json({ error: "id diperlukan" }, 400, origin);
    const temp = "Bestari-" + randomHex(4);
    const salt = randomHex(16);
    const hash = await hashPassword(temp, salt, 100000);
    await env.DB.prepare(`UPDATE users SET password_hash=?,salt=?,iterations=100000 WHERE id=?`).bind(hash, salt, Number(body.id)).run();
    await env.DB.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(Number(body.id)).run();
    return json({ ok: true, temp_password: temp }, 200, origin);
  }
  if (p === "/api/admin/review") {
    if (!["approve", "reject"].includes(body.action) || !body.id) return json({ error: "id/action tidak sah" }, 400, origin);
    await env.DB.prepare(`UPDATE reviews SET status=? WHERE id=?`).bind(body.action === "approve" ? "approved" : "rejected", Number(body.id)).run();
    return json({ ok: true }, 200, origin);
  }
  if (p === "/api/admin/enquiry") {
    if (!body.id) return json({ error: "id diperlukan" }, 400, origin);
    await env.DB.prepare(`UPDATE enquiries SET status=? WHERE id=?`).bind(String(body.status || "dihubungi").slice(0, 40), Number(body.id)).run();
    return json({ ok: true }, 200, origin);
  }
  if (p === "/api/admin/qa") {
    const q = String(body.question || "").trim(), a = String(body.answer || "").trim();
    if (!q || !a) return json({ error: "soalan & jawapan diperlukan" }, 400, origin);
    const r = await env.DB.prepare(`INSERT INTO qa_dynamic(question,keywords,answer,category) VALUES (?,?,?,?)`)
      .bind(q.slice(0, 300), String(body.keywords || "").slice(0, 300), a.slice(0, 2000), String(body.category || "").slice(0, 80)).run();
    gasReport(env, ctx, "soalan", { soalan: q, kata_kunci: String(body.keywords || ""), jawapan: a, kategori: String(body.category || "") });
    return json({ ok: true, id: r.meta?.last_row_id }, 201, origin);
  }
  if (p === "/api/admin/event") {
    const t = String(body.title || "").trim(); if (!t) return json({ error: "tajuk diperlukan" }, 400, origin);
    const row = [t.slice(0, 200), String(body.date || "").slice(0, 10), String(body.time || "").slice(0, 60), String(body.branch || "").slice(0, 120), String(body.audience || "umum").slice(0, 40), String(body.description || "").slice(0, 1000)];
    const r = await env.DB.prepare(`INSERT INTO events(title,event_date,time_text,branch,audience,description) VALUES (?,?,?,?,?,?)`).bind(...row).run();
    gasReport(env, ctx, "event", { tajuk: row[0], tarikh: row[1], masa: row[2], cawangan: row[3], audien: row[4], keterangan: row[5] });
    return json({ ok: true, id: r.meta?.last_row_id }, 201, origin);
  }
  if (p === "/api/admin/bulletin") {
    const t = String(body.title || "").trim(); if (!t) return json({ error: "tajuk diperlukan" }, 400, origin);
    const pinned = body.pinned ? 1 : 0;
    const audience = String(body.audience || "umum").slice(0, 40);
    let template = String(body.template || "").trim().toLowerCase();
    if (!["penting", "umum", "ibu_bapa", "guru", "event"].includes(template)) template = pinned ? "penting" : audience === "guru" ? "guru" : audience === "ibu_bapa" ? "ibu_bapa" : "umum";
    const row = [t.slice(0, 200), String(body.body || "").slice(0, 2000), audience, pinned, template];
    const r = await env.DB.prepare(`INSERT INTO bulletins(title,body,audience,pinned,template) VALUES (?,?,?,?,?)`).bind(...row).run();
    gasReport(env, ctx, "buletin", { tajuk: row[0], isi: row[1], audien: row[2], penting: row[3], template: row[4] });
    return json({ ok: true, id: r.meta?.last_row_id }, 201, origin);
  }
  if (p === "/api/admin/job") {
    const t = String(body.title || "").trim(); if (!t) return json({ error: "tajuk jawatan diperlukan" }, 400, origin);
    const row = [t.slice(0, 200), String(body.branch || "").slice(0, 120), String(body.type || "").slice(0, 80), String(body.description || "").slice(0, 2000), String(body.closing_date || "").slice(0, 10)];
    const r = await env.DB.prepare(`INSERT INTO jobs(title,branch,employment_type,description,closing_date) VALUES (?,?,?,?,?)`).bind(...row).run();
    gasReport(env, ctx, "jawatan", { jawatan: row[0], cawangan: row[1], jenis: row[2], keterangan: row[3], tarikh_tutup: row[4] });
    return json({ ok: true, id: r.meta?.last_row_id }, 201, origin);
  }
  if (p === "/api/admin/program") {
    const title = String(body.title || "").trim(); if (!title) return json({ error: "tajuk program diperlukan" }, 400, origin);
    const pid = (String(body.id || "").trim().toLowerCase() || title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")).slice(0, 60);
    const points = String(body.points || "").split(/[\r\n]+/).map(x => x.trim()).filter(Boolean).slice(0, 12);
    await env.DB.prepare(`INSERT OR REPLACE INTO programs VALUES (?,?,?,?,?)`)
      .bind(pid, title.slice(0, 200), String(body.age || "").slice(0, 80), String(body.color || "blue").slice(0, 20), JSON.stringify(points)).run();
    gasReport(env, ctx, "program", { id: pid, tajuk: title, umur: String(body.age || ""), warna: String(body.color || "blue"), points });
    return json({ ok: true, id: pid }, 201, origin);
  }
  if (p === "/api/admin/dev-report") {
    const title = String(body.title || "").trim();
    if (!title) return json({ error: "tajuk laporan diperlukan" }, 400, origin);
    const category = ["Masalah pada laman web", "Ciri baharu dicadangkan", "Pembetulan maklumat", "Lain-lain"].includes(body.category) ? body.category : "Lain-lain";
    const priority = ["Rendah", "Sederhana", "Tinggi"].includes(body.priority) ? body.priority : "Sederhana";
    const reporter = authUser?.name || authUser?.email || "Admin";
    const r = await env.DB.prepare(`INSERT INTO dev_reports(category,title,body,priority,reporter) VALUES (?,?,?,?,?)`)
      .bind(category, title.slice(0, 200), String(body.body || "").slice(0, 3000), priority, String(reporter).slice(0, 120)).run();
    gasReport(env, ctx, "laporan_dev", { jenis: category, tajuk: title.slice(0, 200), penerangan: String(body.body || "").slice(0, 3000), keutamaan: priority, pelapor: reporter, negara: request.cf?.country || "" });
    return json({ ok: true, id: r.meta?.last_row_id }, 201, origin);
  }
  if (p === "/api/admin/delete") {
    const deletable = ["events", "bulletins", "jobs", "reviews", "qa_dynamic", "programs", "enquiries"];
    if (!deletable.includes(body.table) || body.id === undefined || body.id === "") return json({ error: "table/id tidak sah" }, 400, origin);
    const val = /^\d+$/.test(String(body.id)) ? Number(body.id) : String(body.id);
    await env.DB.prepare(`DELETE FROM ${body.table} WHERE id=?`).bind(val).run();
    return json({ ok: true }, 200, origin);
  }
  if (p === "/api/admin/gas-pull" || p === "/api/admin/gas-pull-data") {
    if (!env.MAIN_GAS_URL) return json({ ok: false, error: "MAIN_GAS_URL belum ditetapkan pada Worker (wrangler secret put MAIN_GAS_URL)." }, 400, origin);
    const action = p.endsWith("gas-pull") ? "soalan" : "data";
    const sep = env.MAIN_GAS_URL.includes("?") ? "&" : "?";
    const data = await fetchJson(`${env.MAIN_GAS_URL}${sep}action=${action}${env.MAIN_GAS_SECRET ? "&secret=" + env.MAIN_GAS_SECRET : ""}`);
    if (!data) return json({ ok: false, error: "Gagal menarik data dari GAS utama." }, 400, origin);
    if (action === "soalan") {
      const items = data.soalan || [];
      await env.DB.prepare(`DELETE FROM qa_dynamic`).run();
      for (const it of items) await env.DB.prepare(`INSERT INTO qa_dynamic(question,keywords,answer,category,active) VALUES (?,?,?,?,?)`)
        .bind(String(it.soalan || "").slice(0, 300), String(it.kata_kunci || "").slice(0, 300), String(it.jawapan || "").slice(0, 2000), String(it.kategori || "").slice(0, 80), "1").run();
      return json({ ok: true, soalan: items.length }, 200, origin);
    }
    await env.DB.prepare(`DELETE FROM events`).run();
    for (const e of data.events || []) await env.DB.prepare(`INSERT INTO events(title,event_date,time_text,branch,audience,description) VALUES (?,?,?,?,?,?)`)
      .bind(String(e.tajuk || "").slice(0, 200), String(e.tarikh || "").slice(0, 10), String(e.masa || "").slice(0, 60), String(e.cawangan || "").slice(0, 120), String(e.audien || "umum").slice(0, 40), String(e.keterangan || "").slice(0, 1000)).run();
    await env.DB.prepare(`DELETE FROM bulletins`).run();
    for (const b of data.bulletins || []) await env.DB.prepare(`INSERT INTO bulletins(title,body,audience,pinned,template) VALUES (?,?,?,?,?)`)
      .bind(String(b.tajuk || "").slice(0, 200), String(b.isi || "").slice(0, 2000), String(b.audien || "umum").slice(0, 40), ["1", "true", "ya"].includes(String(b.penting)) ? 1 : 0, String(b.template || "").slice(0, 20)).run();
    await env.DB.prepare(`DELETE FROM jobs`).run();
    for (const j of data.jobs || []) await env.DB.prepare(`INSERT INTO jobs(title,branch,employment_type,description,closing_date,active) VALUES (?,?,?,?,?,?)`)
      .bind(String(j.jawatan || "").slice(0, 200), String(j.cawangan || "").slice(0, 120), String(j.jenis || "").slice(0, 80), String(j.keterangan || "").slice(0, 2000), String(j.tarikh_tutup || "").slice(0, 10), 1).run();
    return json({ ok: true, counts: { events: (data.events || []).length, bulletins: (data.bulletins || []).length, jobs: (data.jobs || []).length } }, 200, origin);
  }
  return json({ error: "not found" }, 404, origin);
}

export default {
  async fetch(request, env, ctx) {
    const origin = env.ALLOWED_ORIGIN || "*";
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, {
      headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-Admin-Token, Authorization" },
    });
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/api/health")) {
      return json({ ok: true, service: "bestari-chatbot", modelConfigured: !!env.NVIDIA_API_KEY, model: env.NVIDIA_MODEL || MODEL_DEFAULT }, 200, origin);
    }
    if (request.method === "POST" && ["/api/track", "/api/visit"].includes(url.pathname)) {
      return handleTrack(request, env, origin, ctx);
    }
    if (request.method === "POST" && url.pathname === "/api/feedback") {
      return handleFeedback(request, env, origin, ctx);
    }
    if (request.method === "GET" && url.pathname === "/api/stats") {
      return handleStats(env, origin);
    }
    if (url.pathname.startsWith("/api/auth/")) {
      return handleAuth(request, env, origin, url);
    }
    if (url.pathname.startsWith("/api/admin/")) {
      return handleAdmin(request, env, ctx, origin, url);
    }
    const pub = await handlePublic(request, env, origin, url, ctx);
    if (pub) return pub;
    if (request.method !== "POST" || !["/api/chat", "/chat"].includes(url.pathname)) {
      return json({ error: "not found" }, 404, origin);
    }

    let body;
    try { body = await request.json(); } catch { return json({ error: "JSON tidak sah" }, 400, origin); }
    const message = String(body.message || "").trim().slice(0, 500);
    if (!message) return json({ reply: "Taip soalan anda tentang cawangan, program atau pendaftaran.", intent: "empty", suggestions: SUGGESTIONS }, 200, origin);
    if (!env.NVIDIA_API_KEY) return json({ reply: FALLBACK, intent: "ai_unavailable", suggestions: SUGGESTIONS }, 200, origin);

    const history = (Array.isArray(body.history) ? body.history : [])
      .filter(m => ["user", "assistant"].includes(m.role) && m.content)
      .slice(-6).map(m => ({ role: m.role, content: String(m.content).slice(0, 500) }));
    // Imej pilihan (multimodal): data URL atau {media_type,data} — had saiz & jenis ketat
    let imageUrl = null;
    const img = body.image;
    const rawImg = typeof img === "string" ? img : (img?.data && img?.media_type ? `data:${img.media_type};base64,${img.data}` : null);
    if (rawImg && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(rawImg) && rawImg.length < 7_000_000) imageUrl = rawImg;
    const isWeather = /(cuaca|hujan|ribut|panas|suhu|ramalan cuaca|weather|forecast)/i.test(message);
    const contextParts = [await buildContext(env)];
    if (isWeather) contextParts.push(await weatherContext(message));
    const context = contextParts.filter(Boolean).join("\n\n");
    const system = [
      "Anda ialah Pembantu Bestari — pembantu AI mesra yang boleh menjawab APA-APA soalan tentang apa-apa topik, bukan terhad kepada Bestari sahaja. Jawab dalam Bahasa Melayu (atau bahasa pengguna) secara ringkas dan jelas. Akui tidak pasti jika tidak tahu; JANGAN mereka fakta. Nyatakan masa sentiasa dalam format 12 jam AM/PM (bukan PG/PTG).",
      "Gunakan KONTEKS di bawah HANYA apabila soalan berkaitan dengannya (Bestari/cuaca). Untuk soalan umum, jawab secara umum tanpa memaksa konteks Bestari. Jika maklumat Bestari tiada (contohnya yuran/telefon), arahkan ke borang Tanya Pendaftaran di laman. Jika soalan cuaca tetapi tiada data CUACA diberikan, katakan data cuaca tidak tersedia sekarang.",
      "Untuk pendaftaran Bestari: pilih cawangan, isi borang Tanya Pendaftaran, pihak cawangan akan menghubungi.",
      context ? "\nKONTEKS:\n" + context : "",
      "\nMasa semasa (Asia/Kuala_Lumpur): " + new Date().toLocaleString("en-US", { timeZone: "Asia/Kuala_Lumpur", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }),
    ].join("\n");

    const userContent = imageUrl
      ? [{ type: "text", text: message }, { type: "image_url", image_url: { url: imageUrl } }]
      : message;
    const candidates = [...new Set([env.NVIDIA_MODEL || MODEL_DEFAULT, ...MODEL_FALLBACKS])];
    for (const model of candidates) {
      try {
        const r = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": `Bearer ${env.NVIDIA_API_KEY}` },
          body: JSON.stringify({
            model,
            messages: [{ role: "system", content: system }, ...history, { role: "user", content: userContent }],
            max_tokens: 1024, temperature: 0.5, top_p: 1, stream: false,
            ...(model.startsWith("qwen/") ? { chat_template_kwargs: { enable_thinking: true } } : {}),
          }),
        });
        if (!r.ok) {
          console.error(`NVIDIA model ${model} gagal:`, r.status, (await r.text()).slice(0, 200));
          continue;
        }
        const data = await r.json();
        const reply = String(data.choices?.[0]?.message?.content || "").trim();
        if (reply) {
          if (await ensureSchema(env)) {
            const country = request.cf?.country || "";
            await env.DB.prepare(`INSERT INTO chat_logs(question,answer,model,has_image,country,intent) VALUES (?,?,?,?,?,?)`)
              .bind(message.slice(0, 500), reply.slice(0, 2000), model, imageUrl ? 1 : 0, country, "ai").run().catch(() => {});
            gasReport(env, ctx, "chat", { question: message.slice(0, 500), answer: reply.slice(0, 2000), model, has_image: !!imageUrl, country });
          }
          return json({ reply, intent: "ai", model, suggestions: SUGGESTIONS }, 200, origin);
        }
      } catch (err) {
        console.error(`Chatbot AI model ${model} gagal:`, String(err).slice(0, 160));
      }
    }
    return json({ reply: FALLBACK, intent: "ai_unavailable", suggestions: SUGGESTIONS }, 200, origin);
  },
};
