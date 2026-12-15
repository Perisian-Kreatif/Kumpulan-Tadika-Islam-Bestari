/**
 * Chatbot Bestari di Cloudflare Worker.
 * Model: NVIDIA (OpenAI-compatible) — kunci HANYA sebagai Worker secret:
 *   wrangler secret put NVIDIA_API_KEY
 * Model & URL data boleh diubah via wrangler.toml [vars] / dashboard.
 */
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
  }).catch(() => {});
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

export default {
  async fetch(request, env, ctx) {
    const origin = env.ALLOWED_ORIGIN || "*";
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, {
      headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type" },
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
            await env.DB.prepare(`INSERT INTO chat_logs(question,answer,model,has_image,country) VALUES (?,?,?,?,?)`)
              .bind(message.slice(0, 500), reply.slice(0, 2000), model, imageUrl ? 1 : 0, country).run().catch(() => {});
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
