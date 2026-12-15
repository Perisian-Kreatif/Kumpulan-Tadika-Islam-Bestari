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

async function generateImage(env, prompt) {
  // flux.1-dev telah tamat hayat (410) — cuba pengganti semasa mengikut turutan.
  const attempts = [
    { url: "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.2-klein-4b",
      body: { prompt, mode: "Image Generation", width: 1024, height: 1024, seed: 0, steps: 4 } },
    { url: "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell",
      body: { prompt, mode: "base", cfg_scale: 0, width: 1024, height: 1024, seed: 0, steps: 4 } },
    { url: "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-dev",
      body: { prompt, mode: "base", cfg_scale: 3.5, width: 1024, height: 1024, seed: 0, steps: 50 } },
  ];
  for (const a of attempts) {
    try {
      const r = await fetch(a.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json", "Authorization": `Bearer ${env.NVIDIA_API_KEY}` },
        body: JSON.stringify(a.body),
      });
      if (!r.ok) {
        console.error("FLUX gagal:", a.url.split("/").pop(), r.status, (await r.text()).slice(0, 200));
        continue;
      }
      const d = await r.json().catch(() => null);
      const b64 = d?.artifacts?.[0]?.base64 || d?.artifacts?.[0]?.image || d?.images?.[0]?.b64_json || d?.images?.[0]?.image || d?.data?.[0]?.b64_json || null;
      if (b64) return { media_type: b64.startsWith("/9j/") ? "image/jpeg" : "image/png", data: b64 };
    } catch (err) {
      console.error("FLUX ralat:", String(err).slice(0, 160));
    }
  }
  return null;
}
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
    // Jana imej (FLUX) jika pengguna minta gambar dan tiada imej dilampirkan
    if (!imageUrl && /(buatkan|buat|jana|cipta|lukis|generate|create|make|draw)[^.]{0,50}(gambar|imej|image|lukisan|ilustrasi|picture)/i.test(message)) {
      const prompt = message.replace(/^(tolong\s+)?(buatkan|buat|jana|cipta|lukis|generate|create|make|draw)(\s+sebuah)?\s*(gambar|imej|image|lukisan|ilustrasi|picture)?\s*(yang\s*)?(tentang\s*)?/i, "").trim() || message;
      const image = await generateImage(env, prompt);
      if (image) return json({ reply: `Siap! Berikut imej yang dijana: ${prompt}`, intent: "image_gen", image, suggestions: SUGGESTIONS }, 200, origin);
      return json({ reply: "Maaf, imej gagal dijana sekarang. Cuba prompt lain atau cuba lagi sebentar lagi.", intent: "image_gen_failed", suggestions: SUGGESTIONS }, 200, origin);
    }

    const isWeather = /(cuaca|hujan|ribut|panas|suhu|ramalan cuaca|weather|forecast)/i.test(message);
    const contextParts = [await buildContext(env)];
    if (isWeather) contextParts.push(await weatherContext(message));
    const context = contextParts.filter(Boolean).join("\n\n");
    const system = [
      "Anda ialah Pembantu Bestari — pembantu AI mesra yang boleh menjawab APA-APA soalan tentang apa-apa topik, bukan terhad kepada Bestari sahaja. Jawab dalam Bahasa Melayu (atau bahasa pengguna) secara ringkas dan jelas. Akui tidak pasti jika tidak tahu; JANGAN mereka fakta.",
      "Gunakan KONTEKS di bawah HANYA apabila soalan berkaitan dengannya (Bestari/cuaca). Untuk soalan umum, jawab secara umum tanpa memaksa konteks Bestari. Jika maklumat Bestari tiada (contohnya yuran/telefon), arahkan ke borang Tanya Pendaftaran di laman. Jika soalan cuaca tetapi tiada data CUACA diberikan, katakan data cuaca tidak tersedia sekarang.",
      "Untuk pendaftaran Bestari: pilih cawangan, isi borang Tanya Pendaftaran, pihak cawangan akan menghubungi.",
      context ? "\nKONTEKS:\n" + context : "",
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
        if (reply) return json({ reply, intent: "ai", model, suggestions: SUGGESTIONS }, 200, origin);
      } catch (err) {
        console.error(`Chatbot AI model ${model} gagal:`, String(err).slice(0, 160));
      }
    }
    return json({ reply: FALLBACK, intent: "ai_unavailable", suggestions: SUGGESTIONS }, 200, origin);
  },
};
