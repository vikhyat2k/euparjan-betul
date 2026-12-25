# Redmi K20 Pro (Termux) 24/7 Scraper & Remote Control Setup Guide

Run the Euparjan Betul local server (`server.js`), Playwright scrapers, scheduled auto-cycles, and Remote Scraper Control Panel directly on a Redmi K20 Pro via Termux — with manual CAPTCHA login from any browser on your LAN and automatic pushes to your Render dashboard.

---

## 1. Install Termux (F-Droid Only)

1. Uninstall any Play Store version of Termux if present (it is outdated and its repositories are broken).
2. Download and install **Termux** from **F-Droid** (`https://f-droid.org/en/packages/com.termux/`).
3. Optional but recommended: also install **Termux:API** from F-Droid if you want extra wake/battery utilities, though `termux-wake-lock` works natively in the main Termux app.

---

## 2. Install Required Termux Packages

Open Termux and update repositories, then install Node.js LTS, Git, and Chromium:

```bash
pkg update && pkg upgrade -y
pkg install -y nodejs-lts git chromium
```

Verify installations and check the Chromium binary path:

```bash
node -v
git --version
command -v chromium-browser || command -v chromium
```

*(Note the Chromium path output, e.g., `/data/data/com.termux/files/usr/bin/chromium-browser` or `/data/data/com.termux/files/usr/bin/chromium`.)*

---

## 3. Clone Repository & Install Dependencies

Clone the repository into your Termux home directory (avoid `/sdcard` because symlinks and executable permissions fail on Android shared storage):

```bash
cd ~
git clone <YOUR_REPO_URL> Euparjan
cd Euparjan
```

Install root dependencies and scraper dependencies (skipping Playwright's bundled browser download since Termux uses system Chromium):

```bash
npm ci
cd scraper
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci
cd ..
```

---

## 4. Build the Frontend

Build the production React bundle (`dist/`) served by `server.js`:

```bash
npm run build
```

*(Re-run `npm run build` whenever you `git pull` frontend changes.)*

---

## 5. Configure Secrets (`scraper/.admin.env` & `scraper/.render.env`)

Create both gitignored environment files inside `scraper/`:

```bash
cat > scraper/.admin.env <<'EOF'
ADMIN_PIN=choose-a-strong-pin-here
EOF

cat > scraper/.render.env <<'EOF'
RENDER_URL=https://your-app-name.onrender.com
SYNC_SECRET=your-render-sync-secret-here
EOF

chmod 600 scraper/.admin.env scraper/.render.env
```

- `ADMIN_PIN` unlocks the Remote Scraper Control Panel and Center Category Registry actions.
- `RENDER_URL` and `SYNC_SECRET` enable **Push to Render** (`push_to_render.js`) and automatic post-cycle Render syncing.
- **NEVER commit** `scraper/.admin.env`, `scraper/.render.env`, `scraper/.remote_state.json`, or `scraper/output/state.json`. They are already listed in `.gitignore`.

---

## 6. Start the Server with Wake Lock & Headless Chromium

For the quickest **one-tap launch** on Redmi K20 Pro (using Termux + Debian `proot-distro` with `TZ=Asia/Kolkata`):

```bash
bash ~/Euparjan/scripts/start-k20.sh
```

Or run manually:

```bash
termux-wake-lock
export TZ=Asia/Kolkata
export CHROME_PATH="$(command -v chromium-browser || command -v chromium)"
export HEADLESS=true
node server.js
```

> **Tip:** To persist `CHROME_PATH` and `HEADLESS` across Termux restarts, append them to `~/.bashrc`:
> ```bash
> echo 'export CHROME_PATH="$(command -v chromium-browser || command -v chromium)"' >> ~/.bashrc
> echo 'export HEADLESS=true' >> ~/.bashrc
> ```

When started successfully, `server.js` listens on port `10000` (override with `PORT=...` if needed) and exposes both the dashboard and `/api/scraper/*` control endpoints.

---

## 7. Access the Remote Control Panel

- **On the K20 Pro itself:** open Chrome and visit:
  `http://127.0.0.1:10000`
- **From your laptop or another phone on the same Wi-Fi:**
  Find the K20 Pro's LAN IP in Termux (`ip addr show wlan0 | grep 'inet '`) or Android Wi-Fi settings, then open:
  `http://<phone-ip>:10000`

### Using the Remote Control Panel
1. Open the **Remote Scraper (`रिमोट स्क्रैपर`)** item in the sidebar.
2. Enter your `ADMIN_PIN` when prompted to unlock controls.
3. Run individual scrapers (`recon`, `kms_reports`, `slot`, `transport`), trigger a **Fast Cycle** or **Full Cycle**, toggle the **Auto-Cycle Scheduler**, or click **Push to Render**.
4. If the MP E-Uparjan portal session expires (`auth_required`), click **Open Login & CAPTCHA** on the `auth_required` banner — select District (**Betul**), enter your portal username/password, read the live CAPTCHA image fetched by the K20 Pro, and submit. After login succeeds, click **Resume Queue** to continue the paused job/cycle.

---

## 8. MIUI / HyperOS Battery & Background Survival Tips (Redmi K20 Pro)

MIUI / HyperOS aggressively kills background apps unless exempted. Apply all four steps on your K20 Pro:

1. **Disable Battery Saver Restrictions:**
   *Settings → Apps → Manage apps → Termux → Battery saver → **No restrictions*** (do the same for **Termux:API** if installed).
2. **Enable Autostart:**
   *Settings → Apps → Manage apps → Termux → **Autostart** (toggle ON)*.
3. **Lock Termux in Recents:**
   Open the Android Recents/App Switcher view, long-press (or pull down on) the **Termux** card, and tap the **Padlock** icon so "Clear all" does not kill it.
4. **Power & Thermal Hygiene:**
   Keep the K20 Pro plugged into a reliable charger during long scheduled cycles (`full_cycle`), and keep `termux-wake-lock` active (you will see a persistent "Termux — Wake lock held" notification).

---

## 9. `proot-distro` Ubuntu Fallback (If Native Termux Chromium Fails)

If native Termux `chromium` hits an Android sandbox, shared-memory, or Playwright launch incompatibility on your specific ROM, run inside an Ubuntu `proot-distro` container:

```bash
pkg install -y proot-distro
proot-distro install ubuntu
proot-distro login ubuntu
```

Inside Ubuntu `proot`:

```bash
apt update && apt install -y nodejs npm git chromium-browser
# Verify Node >= 20 (install NodeSource 20 LTS if Ubuntu repo ships an older version)
node -v

cd ~
git clone <YOUR_REPO_URL> Euparjan
cd Euparjan
npm ci
cd scraper
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci
cd ..
npm run build

# Create scraper/.admin.env and scraper/.render.env as in Step 5, then start:
export CHROME_PATH="$(command -v chromium-browser || command -v chromium)"
export HEADLESS=true
node server.js
```

Note that `scraper/lib/portal_core.js` automatically adds `--no-sandbox`, `--disable-setuid-sandbox`, `--disable-dev-shm-usage`, and `--disable-gpu` whenever `HEADLESS=true` or `CHROME_PATH` is set on Linux/Android.

---

## 10. Security Note

- **Keep port `10000` LAN-only** (trusted home/office Wi-Fi) or expose it strictly over an encrypted private overlay such as **Tailscale** or an authenticated **Cloudflare Tunnel**.
- **Do not port-forward `10000` directly to the public internet** over plain HTTP.
- Use your **Render deployment** (`RENDER_URL`) for public/remote HTTPS viewing of synced dashboard data. On Render (`RENDER=true`), scraper execution endpoints automatically report `capabilities.enabled: false` so Render acts purely as a read-only viewer backed by synced outputs.

---

## 11. Dual-Mode Laptop Workflows (100% Preserved)

Setting up the K20 Pro does **not** alter or replace any existing laptop workflow. All Windows / laptop tools remain 100% intact and ready whenever preferred:

- `1_CLICK_UPDATE.bat` / `1_CLICK_UPDATE.ps1`
- `cd scraper && node daemon_sync.js`
- `cd scraper && node master_scraper.js`
- Direct CLI runs (`node scraper/slot_scraper.js`, `node scraper/recon_scraper.js`, `node scraper/kms_reports_scraper.js`, `node scraper/society_transport_scraper.js`, `node scraper/push_to_render.js`)

> **Important:** Avoid running simultaneous scrape-and-push cycles from both your laptop and your K20 Pro at the exact same time against the same `RENDER_URL` to prevent overlapping Render sync writes or duplicate portal sessions.
