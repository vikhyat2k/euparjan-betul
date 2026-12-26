#!/usr/bin/env bash
# One-tap Euparjan Betul Remote Scraper launcher for Redmi K20 Pro (Termux + Debian proot-distro)
# Auto-pulls latest code from origin/main (preserving local scraper/output/), rebuilds only when
# frontend files changed, and starts node server.js inside Debian with TZ=Asia/Kolkata.
#
# Usage: bash ~/Euparjan/scripts/start-k20.sh
# Optional: AUTO_UPDATE=0 bash ~/Euparjan/scripts/start-k20.sh  (skip git pull)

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

if [ "${AUTO_UPDATE:-1}" = "1" ] && [ -d "${REPO_DIR}/.git" ]; then
  echo "[start-k20] Checking GitHub for latest updates..."
  cd "${REPO_DIR}"

  BEFORE_SHA="$(git rev-parse HEAD 2>/dev/null || echo "")"
  if git fetch origin main >/dev/null 2>&1; then
    REMOTE_SHA="$(git rev-parse origin/main 2>/dev/null || echo "")"
    if [ -n "${BEFORE_SHA}" ] && [ -n "${REMOTE_SHA}" ] && [ "${BEFORE_SHA}" != "${REMOTE_SHA}" ]; then
      echo "[start-k20] New commit detected (${BEFORE_SHA:0:7} -> ${REMOTE_SHA:0:7}). Updating..."

      STASHED=0
      if ! git diff --quiet -- scraper/output 2>/dev/null; then
        git stash push -m "start-k20-auto-output" -- scraper/output >/dev/null 2>&1 && STASHED=1 || true
      fi

      if git pull --ff-only origin main; then
        if [ "${STASHED}" = "1" ]; then
          # Restore phone's latest scraped data cleanly without JSON conflict markers
          git restore --source='stash@{0}' --worktree -- scraper/output >/dev/null 2>&1 || true
          git stash drop >/dev/null 2>&1 || true
        fi

        CHANGED="$(git diff --name-only "${BEFORE_SHA}" HEAD 2>/dev/null || echo "")"

        if echo "${CHANGED}" | grep -qE '^package(-lock)?\.json$'; then
          echo "[start-k20] package.json changed — running npm ci..."
          npm ci
        fi

        if echo "${CHANGED}" | grep -qE '^scraper/package(-lock)?\.json$'; then
          echo "[start-k20] scraper/package.json changed — running scraper npm ci..."
          (cd scraper && PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci)
        fi

        if echo "${CHANGED}" | grep -qE '^(src/|index\.html|vite\.config\.js|tailwind\.config\.js|postcss\.config\.js|package(-lock)?\.json)'; then
          echo "[start-k20] Frontend changed — running npm run build..."
          npm run build
        else
          echo "[start-k20] Backend/docs only — skipping frontend build."
        fi
      else
        echo "[start-k20] Warning: git pull skipped (local conflict). Starting current version."
        if [ "${STASHED}" = "1" ]; then
          git stash pop >/dev/null 2>&1 || true
        fi
      fi
    else
      echo "[start-k20] Already up to date (${BEFORE_SHA:0:7})."
    fi
  else
    echo "[start-k20] Warning: Could not reach GitHub (offline?). Starting current version."
  fi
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
