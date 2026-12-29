#!/usr/bin/env bash
# Installs a one-tap Termux:Widget home-screen shortcut on Redmi K20 Pro:
#   ~/.shortcuts/Euparjan KMS 2026-27.sh
#
# Run once on K20 Pro (in Termux):
#   bash ~/Euparjan/scripts/install-k20-shortcut.sh
#
# Requires: Termux:Widget (from F-Droid) to add the shortcut/widget to your home screen.

set -euo pipefail

SHORTCUT_DIR="${HOME}/.shortcuts"
SHORTCUT_FILE="${SHORTCUT_DIR}/Euparjan KMS 2026-27.sh"
START_SCRIPT="${HOME}/Euparjan/scripts/start-k20.sh"

mkdir -p "${SHORTCUT_DIR}"

cat > "${SHORTCUT_FILE}" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

START_SCRIPT="${HOME}/Euparjan/scripts/start-k20.sh"

if [ ! -f "${START_SCRIPT}" ]; then
  echo "Error: ${START_SCRIPT} not found."
  read -r -p "Press Enter to close..." _
  exit 1
fi

# Open dashboard in Android browser after a short delay while server boots
if command -v termux-open-url >/dev/null 2>&1; then
  (sleep 6 && termux-open-url "http://127.0.0.1:10000") >/dev/null 2>&1 &
fi

bash "${START_SCRIPT}"
EOF

chmod +x "${SHORTCUT_FILE}"
chmod +x "${START_SCRIPT}" 2>/dev/null || true

echo "Installed one-tap shortcut:"
echo "  ${SHORTCUT_FILE}"
echo ""
echo "Next steps on your K20 Pro:"
echo "  1. Install 'Termux:Widget' from F-Droid (if not already installed)."
echo "  2. Long-press your home screen -> Widgets -> Termux:Widget (1x1 or list)."
echo "  3. Tap 'Euparjan KMS 2026-27.sh' to start the server in one tap!"
