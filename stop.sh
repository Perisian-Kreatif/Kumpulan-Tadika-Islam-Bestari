#!/usr/bin/env bash
# Hentikan pelayan Bestari yang dimulakan oleh start.sh.
# Penggunaan: ./stop.sh [port]   (port hanya untuk cari proses jika fail PID tiada)
set -euo pipefail

DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PORT="${1:-${PORT:-6765}}"
PID_FILE="$DIR/.server.pid"

proc_cmd() {
    local pid="$1"
    if [[ -r "/proc/$pid/cmdline" ]]; then
        tr '\0' ' ' < "/proc/$pid/cmdline"
    else
        ps -p "$pid" -o command= 2>/dev/null || true
    fi
}

# Sahkan PID memang pelayan Bestari projek ini (elak bunuh PID yang telah diguna semula).
is_bestari_pid() {
    local pid="$1" cmd cwd
    cmd="$(proc_cmd "$pid")"
    cwd="$(readlink "/proc/$pid/cwd" 2>/dev/null || true)"
    [[ "$cmd" == *"$DIR/server.py"* ]] || { [[ "$cwd" == "$DIR" && "$cmd" == *"server.py"* ]]; }
}

find_bestari_pid_by_port() {
    local candidates=""
    if command -v ss >/dev/null 2>&1; then
        candidates="$(ss -tlnp 2>/dev/null | grep -E "[:.]${PORT}[[:space:]]" | grep -oE 'pid=[0-9]+' | cut -d= -f2 || true)"
    elif command -v lsof >/dev/null 2>&1; then
        candidates="$(lsof -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true)"
    elif command -v fuser >/dev/null 2>&1; then
        candidates="$(fuser -n tcp "$PORT" 2>/dev/null || true)"
    fi
    local cand
    for cand in $candidates; do
        [[ "$cand" =~ ^[0-9]+$ ]] || continue
        if is_bestari_pid "$cand"; then
            echo "$cand"
            return 0
        fi
    done
    return 1
}

pid=""
if [[ -f "$PID_FILE" ]]; then
    pid="$(tr -d '[:space:]' < "$PID_FILE" || true)"
    if [[ ! "$pid" =~ ^[0-9]+$ ]]; then
        echo "Fail PID tidak sah dibuang: $PID_FILE" >&2
        rm -f "$PID_FILE"
        exit 1
    fi
    if ! kill -0 "$pid" 2>/dev/null; then
        echo "Pelayan sudah berhenti (PID $pid tidak wujud, fail PID dibuang)."
        rm -f "$PID_FILE"
        exit 0
    fi
    if ! is_bestari_pid "$pid"; then
        echo "AMARAN: PID $pid bukan pelayan Bestari, jadi tidak dihentikan. Fail PID dibuang." >&2
        rm -f "$PID_FILE"
        exit 1
    fi
else
    pid="$(find_bestari_pid_by_port || true)"
    if [[ -z "$pid" ]]; then
        echo "Pelayan Bestari tidak berjalan."
        exit 0
    fi
    echo "Fail PID tiada; mengesan pelayan Bestari pada port $PORT (PID $pid)."
fi

kill -TERM "$pid" 2>/dev/null || true
for _ in {1..25}; do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.2
done

if kill -0 "$pid" 2>/dev/null; then
    echo "Proses tidak berhenti dengan SIGTERM, menghantar SIGKILL..."
    kill -KILL "$pid" 2>/dev/null || true
    for _ in {1..25}; do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.2
    done
fi

if kill -0 "$pid" 2>/dev/null; then
    echo "Ralat: tidak dapat hentikan PID $pid. Fail PID dikekalkan." >&2
    exit 1
fi

rm -f "$PID_FILE"
echo "Pelayan dihentikan (PID $pid)."
