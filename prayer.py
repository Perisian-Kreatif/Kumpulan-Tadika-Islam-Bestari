"""Waktu solat Kuala Langat (Zon 3, Selangor) — data offline 2026–2027.

Data dijana oleh tools/import_prayer_times.py daripada Takwim Waktu Solat
Negeri Selangor (Jabatan Mufti Negeri Selangor). Tiada API luar digunakan.
"""
from __future__ import annotations

import json
import os
import re
from datetime import date, datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA_PATH = os.path.join(ROOT, "data", "prayer-times.json")
MYT = timezone(timedelta(hours=8))
PRAYER_KEYS = ("subuh", "zohor", "asar", "maghrib", "isya")
DAY_NAMES = ("Isnin", "Selasa", "Rabu", "Khamis", "Jumaat", "Sabtu", "Ahad")
MONTH_NAMES = ("Januari", "Februari", "Mac", "April", "Mei", "Jun",
               "Julai", "Ogos", "September", "Oktober", "November", "Disember")
MONTH_ALIASES = {
    "jan": 1, "januari": 1, "feb": 2, "februari": 2, "mac": 3, "mar": 3,
    "apr": 4, "april": 4, "mei": 5, "may": 5, "jun": 6, "julai": 7, "jul": 7,
    "ogos": 8, "ogo": 8, "aug": 8, "sep": 9, "september": 9, "okt": 10,
    "oktober": 10, "oct": 10, "nov": 11, "november": 11, "dis": 12, "disember": 12, "dec": 12,
}
_CACHE = None


def data() -> dict:
    global _CACHE
    if _CACHE is None:
        with open(DATA_PATH, encoding="utf-8") as f:
            _CACHE = json.load(f)
    return _CACHE


def today_my(now: datetime | None = None) -> date:
    return (now or datetime.now(MYT)).astimezone(MYT).date() if now else datetime.now(MYT).date()


def day(date_str: str | None = None, now: datetime | None = None) -> dict | None:
    """Pulangkan waktu solat untuk satu tarikh (lalai hari ini, waktu Malaysia)."""
    d = data()
    key = date_str or today_my(now).isoformat()
    values = d["hari"].get(key)
    if not values:
        return None
    return {
        "date": key,
        "state": d["negeri"],
        "district": d["daerah"],
        "zone": d["zon"],
        "times": dict(zip(d["waktu"], values)),
        "labels": dict(zip(d["waktu"], d["label"])),
        "estimated": key in d.get("anggaran", []),
        "source": d["sumber"],
        "years": d.get("tahun", []),
    }


def minutes(value: str) -> int:
    h, m = value.split(":")[:2]
    return int(h) * 60 + int(m)


def fmt12(value: str) -> str:
    h, m = (int(x) for x in value.split(":")[:2])
    suffix = "AM" if h < 12 else "PM"
    h12 = h % 12 or 12
    return f"{h12}:{m:02d} {suffix}"


def date_label(d: date) -> str:
    return f"{DAY_NAMES[d.weekday()]}, {d.day} {MONTH_NAMES[d.month - 1]} {d.year}"


def parse_date(text: str, base: date) -> date | None:
    """Faham 'hari ini', 'esok', 'semalam', '2027-01-01', '1/1/2027', '1 Januari 2027'."""
    t = text.lower()
    if re.search(r"\besok\b|\bbesok\b", t):
        return base + timedelta(days=1)
    if re.search(r"\bsemalam\b|\bkelmarin\b", t):
        return base - timedelta(days=1)
    if re.search(r"\bhari ini\b|\bhari ni\b|\btoday\b", t):
        return base

    m = re.search(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b", t)
    if m:
        try:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None

    m = re.search(r"\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b", t)
    if m:
        dd, mm = int(m.group(1)), int(m.group(2))
        yy = m.group(3)
        year = int(yy) + (2000 if yy and len(yy) == 2 else 0) if yy else base.year
        if not yy and mm < base.month and base.month - mm >= 6:
            year += 1
        try:
            return date(year, mm, dd)
        except ValueError:
            return None

    m = re.search(r"\b(\d{1,2})\s+([a-z]+)\s*(\d{4})?\b", t)
    if m and m.group(2) in MONTH_ALIASES:
        dd, mm = int(m.group(1)), MONTH_ALIASES[m.group(2)]
        year = int(m.group(3)) if m.group(3) else base.year
        if not m.group(3) and mm < base.month and base.month - mm >= 6:
            year += 1
        try:
            return date(year, mm, dd)
        except ValueError:
            return None
    return None


def _next_prayer(day_data: dict, now: datetime) -> tuple[str, str, bool]:
    current = now.astimezone(MYT)
    minute_now = current.hour * 60 + current.minute
    for key in PRAYER_KEYS:
        value = day_data["times"][key]
        if minutes(value) > minute_now:
            return key, value, False
    tomorrow = (current.date() + timedelta(days=1)).isoformat()
    nd = day(tomorrow)
    return "subuh", (nd or day_data)["times"]["subuh"], True


def answer(message: str, now: datetime | None = None) -> str | None:
    """Jawapan chat tentang waktu solat; None jika mesej bukan tentang solat."""
    t = (message or "").lower()
    keywords = ("waktu solat", "solat", "azan", "subuh", "imsak", "syuruq", "zohor",
                "zuhr", "asar", "maghrib", "isya", "isyraq", "dhuha", "berbuka", "sahur")
    if not any(k in t for k in keywords):
        return None

    current = now or datetime.now(MYT)
    base = current.astimezone(MYT).date() if current.tzinfo else current.date()
    target = parse_date(t, base) or base
    d = day(target.isoformat(), current)
    if not d:
        years = data().get("tahun", [])
        span = f"{years[0]}–{years[-1]}" if years else "2026–2027"
        return (f"Maaf, data waktu solat yang saya ada hanya untuk {span} "
                f"(Kuala Langat, Zon 3). Sila rujuk laman JAKIM untuk tarikh itu.")

    times = d["times"]
    lines = [
        f"Waktu solat Kuala Langat — {date_label(target)}",
        f"Imsak {fmt12(times['imsak'])} · Subuh {fmt12(times['subuh'])} · Syuruq {fmt12(times['syuruq'])}",
        f"Zohor {fmt12(times['zohor'])} · Asar {fmt12(times['asar'])}",
        f"Maghrib {fmt12(times['maghrib'])} · Isya {fmt12(times['isya'])}",
    ]
    if target == base:
        key, value, tomorrow = _next_prayer(d, current)
        label = d["labels"].get(key, key.title())
        lines.append(f"Seterusnya: {label} {'esok' if tomorrow else 'hari ini'}, {fmt12(value)}.")
    if d["estimated"]:
        lines.append("Nota: waktu untuk tarikh ini adalah anggaran.")
    return "\n".join(lines)


if __name__ == "__main__":
    print(answer("waktu solat hari ini"))
    print()
    print(answer("waktu solat esok"))
    print()
    print(answer("subuh 1 Januari 2027"))
