/* global process */
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

function scraperBridgePlugin() {
  const attachMiddleware = (middlewares) => {
    middlewares.use((req, res, next) => {
      const reqUrl = (req.url || '').split('?')[0];

      // Serve scraper output status & registry summary
      if (reqUrl === '/euparjan/api/scraper-status' || reqUrl === '/api/scraper-status') {
        const outDir = path.resolve(ROOT_DIR, 'scraper', 'output');
        const regPath = path.resolve(ROOT_DIR, 'scraper', 'url_registry.json');
        const files = [];

        if (fs.existsSync(outDir)) {
          for (const name of fs.readdirSync(outDir)) {
            if (name.endsWith('.json')) {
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

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ files, registrySummary }));
        return;
      }

      // Safely serve JSON files from scraper/output/
      const prefixMatch = reqUrl.match(/^\/(?:euparjan\/)?scraper\/output\/([a-zA-Z0-9_.-]+\.json)$/);
      if (prefixMatch) {
        const safeName = path.basename(prefixMatch[1]);
        const target = path.resolve(ROOT_DIR, 'scraper', 'output', safeName);
        if (!fs.existsSync(target)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'File not found', file: safeName }));
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        fs.createReadStream(target).pipe(res);
        return;
      }

      next();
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
