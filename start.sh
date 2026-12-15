#!/usr/bin/env bash
# Mula pelayan Bestari di latar belakang.
# Penggunaan: ./start.sh [port]   atau   PORT=8080 ./start.sh
# Hentikan dengan: ./stop.sh
set -euo pipefail

DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PORT="${1:-${PORT:-6765}}"
PID_FILE="$DIR/.server.pid"
LOG_FILE="$DIR/server.log"
BASE_URL="http://localhost:${PORT}"

PYTHON_BIN=""
for py in python3 python; do
    if command -v "$py" >/dev/null 2>&1; then
        PYTHON_BIN="$py"
        break
    fi
done
if [[ -z "$PYTHON_BIN" ]]; then
    echo "Ralat: Python tidak dijumpai. Pasang Python 3 dahulu." >&2
    exit 1
fi

proc_cmd() {
    local pid="$1"
    if [[ -r "/proc/$pid/cmdline" ]]; then
        tr '\0' ' ' < "/proc/$pid/cmdline"
    else
        ps -p "$pid" -o command= 2>/dev/null || true
    fi
}

is_bestari_server() {
    local cmd
    cmd="$(proc_cmd "$1")"
    [[ "$cmd" == *"$DIR/server.py"* ]]
}

# Sudah berjalan melalui skrip ini?
if [[ -f "$PID_FILE" ]]; then
    old_pid="$(tr -d '[:space:]' < "$PID_FILE" || true)"
    if [[ "$old_pid" =~ ^[0-9]+$ ]] && kill -0 "$old_pid" 2>/dev/null && is_bestari_server "$old_pid"; then
        echo "Pelayan sudah berjalan (PID $old_pid): $BASE_URL"
        exit 0
    fi
    echo "Fail PID lama tidak sah dibuang."
    rm -f "$PID_FILE"
fi

# Port sudah digunakan proses lain?
if "$PYTHON_BIN" -c 'import socket,sys; s=socket.socket(); s.settimeout(0.5); sys.exit(0 if s.connect_ex(("127.0.0.1", int(sys.argv[1]))) == 0 else 1)' "$PORT" 2>/dev/null; then
    echo "Ralat: port $PORT sudah digunakan oleh proses lain." >&2
    echo "Hentikan proses itu dahulu, atau jalankan dengan port lain: ./start.sh <port>" >&2
    exit 1
fi

nohup "$PYTHON_BIN" "$DIR/server.py" "$PORT" >>"$LOG_FILE" 2>&1 &
pid=$!
printf '%s\n' "$pid" > "$PID_FILE"

health_ok() {
    if command -v curl >/dev/null 2>&1; then
        curl -fsS --max-time 1 "$BASE_URL/api/health" >/dev/null 2>&1
    elif command -v wget >/dev/null 2>&1; then
        wget -qO- --timeout=1 "$BASE_URL/api/health" >/dev/null 2>&1
    else
        "$PYTHON_BIN" -c 'import urllib.request,sys; urllib.request.urlopen(sys.argv[1], timeout=1)' "$BASE_URL/api/health" >/dev/null 2>&1
    fi
}

for _ in {1..25}; do
    if ! kill -0 "$pid" 2>/dev/null; then
        echo "Ralat: pelayan mati sebaik sahaja dimulakan. Log terakhir:" >&2
        tail -n 20 "$LOG_FILE" >&2 || true
        rm -f "$PID_FILE"
        exit 1
    fi
    if health_ok; then
        echo "Pelayan dimulakan (PID $pid)"
        echo "  Laman : $BASE_URL"
        echo "  MCP   : $BASE_URL/mcp"
        echo "  Log   : $LOG_FILE"
        echo "Hentikan dengan: ./stop.sh"
        exit 0
    fi
    sleep 0.2
done

echo "Ralat: pelayan tidak menjawab health-check dalam 5 saat. Log terakhir:" >&2
tail -n 20 "$LOG_FILE" >&2 || true
kill "$pid" 2>/dev/null || true
rm -f "$PID_FILE"
exit 1
