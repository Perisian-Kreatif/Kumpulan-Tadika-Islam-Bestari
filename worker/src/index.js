/**
 * Chatbot Bestari di Cloudflare Worker.
 * Model: NVIDIA (OpenAI-compatible) — kunci HANYA sebagai Worker secret:
 *   wrangler secret put NVIDIA_API_KEY
 * Model & URL data boleh diubah via wrangler.toml [vars] / dashboard.
 */
const MODEL_DEFAULT = "meta/llama-3.2-11b-vision-instruct"; // multimodal (teks + imej)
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

async function fetchJson(url) {
  try {
    const r = await fetch(url, { cf: { cacheTtl: 300 } });
    return r.ok ? await r.json() : null;
  } catch { return null; }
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

export default {
  async fetch(request, env) {
    const origin = env.ALLOWED_ORIGIN || "*";
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, {
      headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type" },
    });
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/api/health")) {
      return json({ ok: true, service: "bestari-chatbot", modelConfigured: !!env.NVIDIA_API_KEY, model: env.NVIDIA_MODEL || MODEL_DEFAULT }, 200, origin);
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
    const context = await buildContext(env);
    const system = [
      "Anda ialah pembantu Tadika dan Taska Islam Bestari, Kuala Langat. Jawab ringkas, mesra dan prihatin dalam Bahasa Melayu sahaja.",
      "Gunakan konteks di bawah. Jika maklumat tiada (contohnya yuran atau telefon cawangan), katakan perlu tanya cawangan melalui borang di laman — JANGAN mereka fakta.",
      "Untuk pendaftaran: pilih cawangan, isi borang Tanya Pendaftaran, pihak cawangan akan menghubungi.",
      context ? "\nKONTEKS:\n" + context : "",
    ].join("\n");

    const userContent = imageUrl
      ? [{ type: "text", text: message }, { type: "image_url", image_url: { url: imageUrl } }]
      : message;
    try {
      const r = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${env.NVIDIA_API_KEY}` },
        body: JSON.stringify({
          model: env.NVIDIA_MODEL || MODEL_DEFAULT,
          messages: [{ role: "system", content: system }, ...history, { role: "user", content: userContent }],
          max_tokens: 350, temperature: 0.3, stream: false,
        }),
      });
      if (!r.ok) {
        console.error("NVIDIA API gagal:", r.status, (await r.text()).slice(0, 300));
        throw new Error(`NVIDIA HTTP ${r.status}`);
      }
      const data = await r.json();
      const reply = String(data.choices?.[0]?.message?.content || FALLBACK).trim();
      return json({ reply, intent: "ai", suggestions: SUGGESTIONS }, 200, origin);
    } catch (err) {
      console.error("Chatbot AI gagal:", String(err).slice(0, 200));
      return json({ reply: FALLBACK, intent: "ai_unavailable", suggestions: SUGGESTIONS }, 200, origin);
    }
  },
};
