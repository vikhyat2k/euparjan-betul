/* global process */
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath } from 'url'
import { createCenterRegistryRouter } from './server/centerRegistryApi.js'

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const handleCenterRegistry = createCenterRegistryRouter({ rootDir: ROOT_DIR });

function scraperBridgePlugin() {
  const attachMiddleware = (middlewares) => {
    middlewares.use((req, res, next) => {
      handleCenterRegistry(req, res)
        .then((handled) => {
          if (handled) return;
          const reqUrl = (req.url || '').split('?')[0];

      // Serve scraper output status & registry summary
      if (reqUrl === '/euparjan/api/scraper-status' || reqUrl === '/api/scraper-status') {
        const outDir = path.resolve(ROOT_DIR, 'scraper', 'output');
        const regPath = path.resolve(ROOT_DIR, 'scraper', 'url_registry.json');
        const files = [];

        if (fs.existsSync(outDir)) {
          for (const name of fs.readdirSync(outDir)) {
            if (name.endsWith('.json') && name !== 'state.json') {
              const stat = fs.statSync(path.join(outDir, name));
              files.push({
                name,
                sizeBytes: stat.size,
                mtimeMs: Math.round(stat.mtimeMs),
                updatedAt: stat.mtime.toISOString(),
              });
            }
          }
        }

        let registrySummary = null;
        if (fs.existsSync(regPath)) {
          try {
            registrySummary = JSON.parse(fs.readFileSync(regPath, 'utf8')).summary || null;
          } catch {
            registrySummary = null;
          }
        }

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.end(JSON.stringify({ files, registrySummary }));
        return;
      }

      // Launch local PowerShell + jit_scraper.js window (local Windows dev/preview only)
      if ((reqUrl === '/euparjan/api/launch-jit' || reqUrl === '/api/launch-jit') && req.method === 'POST') {
        const scraperDir = path.resolve(ROOT_DIR, 'scraper');
        const jitScript = path.join(scraperDir, 'jit_scraper.js');
        if (!fs.existsSync(jitScript)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'jit_scraper.js not found' }));
          return;
        }
        try {
          const psCmd = `$Host.UI.RawUI.WindowTitle = 'JIT PFMS 26K Scraper'; Set-Location '${scraperDir.replace(/'/g, "''")}'; node jit_scraper.js`;
          const child = spawn(
            'cmd.exe',
            ['/c', 'start', '""', 'powershell.exe', '-NoProfile', '-NoExit', '-ExecutionPolicy', 'Bypass', '-Command', psCmd],
            { detached: true, stdio: 'ignore', windowsHide: false }
          );
          child.unref();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, launched: true }));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Failed to launch PowerShell' }));
        }
        return;
      }

      // Safely serve JSON files from scraper/output/ (including history/*.json, excluding state.json)
      const prefixMatch = reqUrl.match(/^\/(?:euparjan\/)?scraper\/output\/((?:history\/)?[a-zA-Z0-9_.-]+\.json)$/);
      if (prefixMatch && !prefixMatch[1].includes('..')) {
        const isHistory = prefixMatch[1].startsWith('history/');
        const safeName = path.basename(prefixMatch[1]);
        if (!isHistory && safeName === 'state.json') {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Forbidden' }));
          return;
        }
        const target = isHistory
          ? path.resolve(ROOT_DIR, 'scraper', 'output', 'history', safeName)
          : path.resolve(ROOT_DIR, 'scraper', 'output', safeName);
        if (!fs.existsSync(target)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'File not found', file: prefixMatch[1] }));
          return;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        fs.createReadStream(target).pipe(res);
        return;
      }

      next();
        })
        .catch(next);
    });
  };

  return {
    name: 'euparjan-scraper-bridge',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_URL || '/euparjan/',
  plugins: [react(), scraperBridgePlugin()],
  server: {
    port: 5180,
    strictPort: false,
    host: '0.0.0.0',
  },
})
