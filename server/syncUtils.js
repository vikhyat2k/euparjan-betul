import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { Buffer } from 'node:buffer';
import { mergeRegistryPayloads } from './centerRegistryApi.js';

export const MAX_COMPRESSED_SYNC_BYTES = 15 * 1024 * 1024;
export const MAX_UNCOMPRESSED_SYNC_BYTES = 50 * 1024 * 1024;

function sanitizeSourceHost(raw) {
  if (raw == null) return null;
  let cleaned = '';
  for (const ch of String(raw)) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code !== 0x7f) {
      cleaned += ch;
    }
  }
  const trimmed = cleaned.trim().slice(0, 80);
  return trimmed || null;
}

/**
 * Decode a sync request body, supporting gzip compression up to maxUncompressedBytes.
 */
export function decodeSyncBody(
  rawBuf,
  contentEncoding,
  maxUncompressedBytes = MAX_UNCOMPRESSED_SYNC_BYTES,
) {
  const buf = Buffer.isBuffer(rawBuf) ? rawBuf : Buffer.from(rawBuf || '');
  const isGzip = String(contentEncoding || '').toLowerCase().includes('gzip');

  if (!isGzip) {
    if (buf.length > maxUncompressedBytes) {
      const err = new Error('Sync payload exceeds maximum uncompressed size');
      err.statusCode = 413;
      return Promise.reject(err);
    }
    return Promise.resolve(buf);
  }

  return new Promise((resolve, reject) => {
    zlib.gunzip(buf, { maxOutputLength: maxUncompressedBytes }, (err, decoded) => {
      if (!err) {
        resolve(decoded);
        return;
      }
      const isOverflow =
        err.code === 'ERR_BUFFER_TOO_LARGE' ||
        (err.code === 'Z_BUF_ERROR' && /maxOutputLength/i.test(err.message || ''));
      const outErr = new Error(
        isOverflow
          ? 'Decompressed sync payload exceeds size limit'
          : `Invalid gzip payload: ${err.message}`,
      );
      outErr.statusCode = isOverflow ? 413 : 400;
      reject(outErr);
    });
  });
}

/**
 * Validate and persist allowlisted sync files into outputDir, returning written paths and sanitized sourceHost.
 */
export function applySyncFiles(body, outputDir) {
  const files = body?.files;
  if (!files || typeof files !== 'object' || Array.isArray(files)) {
    const err = new Error('Expected { files: { "<name>.json": <data> } }');
    err.statusCode = 400;
    throw err;
  }

  const resolvedOutputDir = path.resolve(outputDir);
  if (!fs.existsSync(resolvedOutputDir)) {
    fs.mkdirSync(resolvedOutputDir, { recursive: true });
  }

  const written = [];
  for (const [name, content] of Object.entries(files)) {
    const isTopLevel = /^[a-zA-Z0-9_.-]+\.json$/.test(name) && !name.includes('..');
    const isHistoryFile = /^history\/[a-zA-Z0-9_.-]+\.json$/.test(name) && !name.includes('..');
    const baseName = path.basename(name);
    if ((!isTopLevel && !isHistoryFile) || name === 'state.json' || baseName === 'state.json') {
      continue;
    }

    const relPath = isHistoryFile ? path.join('history', baseName) : baseName;
    const safePath = path.resolve(resolvedOutputDir, relPath);
    if (!safePath.startsWith(resolvedOutputDir + path.sep)) continue;

    if (isHistoryFile) {
      const historyDir = path.join(resolvedOutputDir, 'history');
      if (!fs.existsSync(historyDir)) fs.mkdirSync(historyDir, { recursive: true });
    }

    let serialized;
    if (!isHistoryFile && baseName === 'center_category_history.json') {
      let incomingObj;
      try {
        incomingObj = typeof content === 'string' ? JSON.parse(content) : content;
      } catch (parseErr) {
        const err = new Error(`Invalid JSON in ${name}: ${parseErr.message}`);
        err.statusCode = 400;
        throw err;
      }
      let existingObj = null;
      if (fs.existsSync(safePath)) {
        try {
          existingObj = JSON.parse(fs.readFileSync(safePath, 'utf8'));
        } catch {
          existingObj = null;
        }
      }
      serialized = JSON.stringify(mergeRegistryPayloads(existingObj, incomingObj), null, 2);
    } else {
      serialized = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
    }

    fs.writeFileSync(safePath, serialized, 'utf8');
    written.push(name);
  }

  const sourceHost = sanitizeSourceHost(body.sourceHost);
  return { written, sourceHost };
}
