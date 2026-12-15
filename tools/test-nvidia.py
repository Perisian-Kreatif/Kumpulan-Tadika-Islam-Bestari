"""Uji endpoint NVIDIA (Qwen4) dari terminal lokal. Kunci dibaca daripada .env projek.
Penggunaan: python3 tools/test-nvidia.py ["soalan anda"]   (stdlib sahaja)
"""
import json, os, sys, urllib.request, urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def load_env():
    env = {}
    path = os.path.join(ROOT, ".env")
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip()
    return env

if __name__ == "__main__":
    env = load_env()
    key = env.get("NVIDIA_API_KEY", "")
    if not key:
        print("NVIDIA_API_KEY kosong dalam .env — tampal kunci build.nvidia.com anda ke dalam")
        print(f"{os.path.join(ROOT, '.env')} (baris NVIDIA_API_KEY=), kemudian jalankan semula.")
        sys.exit(1)
    model = env.get("NVIDIA_MODEL", "qwen/qwen4-35b-a3b")
    base = env.get("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1").rstrip("/")
    question = " ".join(sys.argv[1:]) or "Senaraikan cawangan Tadika dan Taska Islam Bestari"
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": "Anda pembantu Bestari. Jawab ringkas dalam Bahasa Melayu."},
            {"role": "user", "content": question},
        ],
        "max_tokens": 1024, "temperature": 0.5, "top_p": 1, "stream": False,
        "chat_template_kwargs": {"enable_thinking": True},
    }
    req = urllib.request.Request(
        f"{base}/chat/completions", data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        print(f"GAGAL HTTP {e.code}: {e.read().decode()[:300]}")
        sys.exit(1)
    print(data["choices"][0]["message"]["content"].strip())
