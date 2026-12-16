#!/usr/bin/env python3
"""Import waktu solat Kuala Langat (Zon 3, Selangor) ke data laman Bestari.

Sumber (lalai): /home/server-2050/Meta-Space/SGR Selangor
  - 2026/sgr03_data.json
  - 2027/sgr03_2027_data.json

Hasil:
  - data/prayer-times.json        (dibaca oleh server.py + sandaran hos statik)
  - worker/src/prayer-times.js    (dibundel ke Cloudflare Worker)

Jalankan semula bila data tahun baharu tersedia:
  python3 tools/import_prayer_times.py
  python3 tools/import_prayer_times.py --source "/laluan/ke/SGR Selangor"
"""
from __future__ import annotations

import argparse
import json
import os
from datetime import date, datetime, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_SOURCE = "/home/server-2050/Meta-Space/SGR Selangor"
TIMES = ["imsak", "subuh", "syuruq", "zohor", "asar", "maghrib", "isya"]
LABELS = ["Imsak", "Subuh", "Syuruq", "Zohor", "Asar", "Maghrib", "Isya"]


def read_days(path: str) -> tuple[dict, dict]:
    with open(path, encoding="utf-8") as f:
        raw = json.load(f)
    meta = {k: v for k, v in raw.items() if k != "jadual"}
    days = {}
    for row in raw.get("jadual", []):
        tarikh = row.get("tarikh")
        waktu = row.get("waktu") or {}
        values = []
        for name in TIMES:
            item = waktu.get(name)
            if isinstance(item, dict):
                values.append(item.get("24h") or item.get("12h"))
            else:
                values.append(item)
        if not tarikh or len(values) != len(TIMES) or not all(values):
            raise SystemExit(f"Entri tidak lengkap dalam {path}: {tarikh!r}")
        days[tarikh] = values
    return meta, days


def to_minutes(value: str) -> int:
    h, m = value.split(":")[:2]
    return int(h) * 60 + int(m)


def to_hhmm(minutes: float) -> str:
    total = int(round(minutes)) % (24 * 60)
    return f"{total // 60:02d}:{total % 60:02d}"


def fill_gaps(days: dict[str, list[str]]) -> tuple[dict[str, list[str]], list[str]]:
    """Isi tarikh yang tiada dalam sumber secara interpolasi (ditanda anggaran)."""
    start = date.fromisoformat(min(days))
    end = date.fromisoformat(max(days))
    filled = dict(days)
    estimated = []
    cur = start
    while cur <= end:
        key = cur.isoformat()
        if key not in filled:
            prev_key = next_key = None
            probe = cur - timedelta(days=1)
            while probe >= start:
                if probe.isoformat() in filled:
                    prev_key = probe.isoformat()
                    break
                probe -= timedelta(days=1)
            probe = cur + timedelta(days=1)
            while probe <= end:
                if probe.isoformat() in filled:
                    next_key = probe.isoformat()
                    break
                probe += timedelta(days=1)
            if prev_key and next_key:
                a, b = filled[prev_key], filled[next_key]
                filled[key] = [to_hhmm((to_minutes(x) + to_minutes(y)) / 2) for x, y in zip(a, b)]
            elif prev_key:
                filled[key] = list(filled[prev_key])
            elif next_key:
                filled[key] = list(filled[next_key])
            else:
                raise SystemExit(f"Tidak dapat mengisi tarikh {key}")
            estimated.append(key)
        cur += timedelta(days=1)
    return dict(sorted(filled.items())), estimated


def source_files(folder: str) -> list[tuple[str, str]]:
    candidates = [
        ("2026", os.path.join(folder, "2026", "sgr03_data.json")),
        ("2027", os.path.join(folder, "2027", "sgr03_2027_data.json")),
    ]
    found = [(year, path) for year, path in candidates if os.path.isfile(path)]
    if not found:
        raise SystemExit(f"Tiada fail sgr03_data.json / sgr03_2027_data.json dalam {folder}")
    return found


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", default=os.environ.get("SGR_SELANGOR_DIR", DEFAULT_SOURCE))
    args = parser.parse_args()

    days: dict[str, list[str]] = {}
    meta: dict = {}
    for year, path in source_files(args.source):
        m, d = read_days(path)
        days.update(d)
        meta = {**meta, **{k: v for k, v in m.items() if v}}
        print(f"  {year}: {len(d)} hari — {os.path.basename(path)}")

    days, estimated = fill_gaps(days)
    years = sorted({d[:4] for d in days})
    payload = {
        "negeri": meta.get("negeri", "Selangor"),
        "daerah": meta.get("daerah", "Klang, Kuala Langat"),
        "zon": str(meta.get("zon", "3")),
        "tahun": years,
        "sumber": "Takwim Waktu Solat Negeri Selangor (Zon 3: Klang & Kuala Langat), "
                  "Jabatan Mufti Negeri Selangor — 2026–2027",
        "nota": "Waktu 24 jam (UTC+8). Tarikh dalam senarai 'anggaran' diisi secara interpolasi kerana tiada dalam sumber asal.",
        "dikemas_kini": date.today().isoformat(),
        "waktu": TIMES,
        "label": LABELS,
        "anggaran": estimated,
        "hari": days,
    }

    out_json = os.path.join(ROOT, "data", "prayer-times.json")
    os.makedirs(os.path.dirname(out_json), exist_ok=True)
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
        f.write("\n")

    worker_js = os.path.join(ROOT, "worker", "src", "prayer-times.js")
    os.makedirs(os.path.dirname(worker_js), exist_ok=True)
    with open(worker_js, "w", encoding="utf-8") as f:
        f.write("// Dijana oleh tools/import_prayer_times.py — jangan edit manual.\n")
        f.write("// Sumber: Takwim Waktu Solat Negeri Selangor, Zon 3 (Klang & Kuala Langat).\n")
        f.write("export const PRAYER_META = " + json.dumps(
            {k: payload[k] for k in ("negeri", "daerah", "zon", "tahun", "sumber", "nota", "dikemas_kini", "waktu", "label", "anggaran")},
            ensure_ascii=False, indent=1) + ";\n\n")
        f.write("export const PRAYER_DAYS = " + json.dumps(days, ensure_ascii=False, indent=1) + ";\n")

    print(f"OK — {len(days)} hari ({years[0]}–{years[-1]}) → data/prayer-times.json")
    print(f"     anggaran diisi: {len(estimated)}" + (f" ({', '.join(estimated)})" if estimated else ""))
    print(f"     Worker data: {worker_js}")


if __name__ == "__main__":
    main()
