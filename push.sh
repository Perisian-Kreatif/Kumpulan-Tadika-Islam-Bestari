#!/usr/bin/env bash
# Tolak (commit + push) ke GitHub dari Linux. Penggunaan: ./push.sh "mesej commit"
# Versi Windows: push.bat. Token dibaca daripada .env (GITHUB_TOKEN) tanpa didedahkan dalam URL.
set -euo pipefail

DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"
MSG="${1:-Kemas kini laman Bestari $(date '+%Y-%m-%d %H:%M')}"

# Cap masa deploy dijana semula pada setiap push supaya footer sentiasa tepat.
printf '// Dijana automatik oleh push.sh pada setiap deploy — jangan edit manual.\nexport const DEPLOY_TIME = "%s";\n' "$(TZ=Asia/Kuala_Lumpur date '+%Y-%m-%dT%H:%M:%S+08:00')" > "$DIR/js/deploy-info.js"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo "Ralat: folder ini bukan git repo. Jalankan: git init -b main" >&2
    exit 1
fi
if ! git remote get-url origin >/dev/null 2>&1; then
    echo "Ralat: remote 'origin' belum ditetapkan." >&2
    exit 1
fi

git add -A
if git diff --cached --quiet; then
    echo "Tiada perubahan untuk di-commit."
else
    git commit -m "$MSG" >/dev/null
    echo "Commit dibuat: $MSG"
fi

BRANCH="$(git branch --show-current)"
[[ -n "$BRANCH" ]] || BRANCH="main"

if [[ -f "$DIR/.env" ]] && grep -q '^GITHUB_TOKEN=' "$DIR/.env"; then
    ASK="$DIR/.git-askpass.tmp.sh"
    trap 'rm -f "$ASK"' EXIT
    {
        echo '#!/bin/sh'
        echo 'case "$1" in'
        echo '  *Username*) echo "x-access-token" ;;'
        echo "  *Password*) grep '^GITHUB_TOKEN=' \"$DIR/.env\" | cut -d= -f2- ;;"
        echo 'esac'
    } > "$ASK"
    chmod 700 "$ASK"
    GIT_ASKPASS="$ASK" GIT_TERMINAL_PROMPT=0 git push origin "$BRANCH"
else
    git push origin "$BRANCH"
fi
echo "Siap: push ke origin/$BRANCH berjaya."
