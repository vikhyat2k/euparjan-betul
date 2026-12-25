#!/usr/bin/env bash
# One-tap Euparjan Betul Remote Scraper launcher for Redmi K20 Pro (Termux + Debian proot-distro)
# Usage: bash ~/Euparjan/scripts/start-k20.sh

set -euo pipefail

REPO_DIR="${HOME}/Euparjan"

if command -v termux-wake-lock >/dev/null 2>&1; then
  termux-wake-lock
  echo "[start-k20] Acquired termux-wake-lock"
fi

if ! command -v proot-distro >/dev/null 2>&1; then
  echo "[start-k20] Error: proot-distro not installed. Run: pkg install -y proot-distro && proot-distro install debian"
  exit 1
fi

echo "[start-k20] Starting Euparjan server inside Debian (TZ=Asia/Kolkata, HEADLESS=true)..."
exec proot-distro login debian --shared-tmp -- bash -c "
  set -e
  cd '/data/data/com.termux/files/home/Euparjan'
  export TZ=Asia/Kolkata
  export CHROME_PATH=/usr/bin/chromium
  export HEADLESS=true
  exec node server.js
"
