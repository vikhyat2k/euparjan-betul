import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Buffer } from 'node:buffer';
import {
  MAX_COMPRESSED_SYNC_BYTES,
  MAX_UNCOMPRESSED_SYNC_BYTES,
  decodeSyncBody,
  applySyncFiles,
} from './syncUtils.js';
import { authorizeAdminRequest } from './centerRegistryApi.js';

function withTempDir(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-sync-'));
  return Promise.resolve()
    .then(() => fn(tmpDir))
    .finally(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });
}

test('plain JSON payload decodes and writes top-level json file with null sourceHost', async () => {
  await withTempDir(async (tmpDir) => {
    const raw = Buffer.from(JSON.stringify({ files: { 'a.json': { x: 1 } } }), 'utf8');
    const decoded = await decodeSyncBody(raw, '');
    const parsed = JSON.parse(decoded.toString('utf8'));
    const result = applySyncFiles(parsed, tmpDir);

    assert.deepEqual(result.written, ['a.json']);
    assert.equal(result.sourceHost, null);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmpDir, 'a.json'), 'utf8')), { x: 1 });
  });
});

test('gzipped JSON payload with content-encoding gzip and sourceHost decodes and writes files', async () => {
  await withTempDir(async (tmpDir) => {
    const payload = {
      sourceHost: 'k20-pro',
      files: {
        'b.json': JSON.stringify({ ok: true }),
        'history/2026-12-20.json': { snap: 1 },
      },
    };
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'));
    const decoded = await decodeSyncBody(gz, 'gzip');
    const parsed = JSON.parse(decoded.toString('utf8'));
    const result = applySyncFiles(parsed, tmpDir);

    assert.deepEqual(result.written, ['b.json', 'history/2026-12-20.json']);
    assert.equal(result.sourceHost, 'k20-pro');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmpDir, 'b.json'), 'utf8')), { ok: true });
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(tmpDir, 'history', '2026-12-20.json'), 'utf8')),
      { snap: 1 },
    );
  });
});

test('corrupt gzip payload rejects with statusCode 400', async () => {
  const corrupt = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xfe, 0x00]);
  await assert.rejects(
    () => decodeSyncBody(corrupt, 'gzip'),
    (err) => err instanceof Error && err.statusCode === 400,
  );
});

test('gzip payload exceeding maxUncompressedBytes rejects with statusCode 413', async () => {
  const big = Buffer.from('A'.repeat(4096), 'utf8');
  const gz = zlib.gzipSync(big);
  assert.ok(gz.length < 1024);

  await assert.rejects(
    () => decodeSyncBody(gz, 'gzip', 1024),
    (err) => err instanceof Error && err.statusCode === 413,
  );
});

test('applySyncFiles skips state.json and path traversal entries', async () => {
  await withTempDir(async (tmpDir) => {
    const parentSecret = path.join(path.dirname(tmpDir), 'secret.json');
    const result = applySyncFiles(
      {
        files: {
          'state.json': { secret: true },
          'history/state.json': { secret: true },
          '../secret.json': { secret: true },
          'history/../secret.json': { secret: true },
          'nested/bad.json': { bad: true },
          'valid.json': { ok: 1 },
        },
      },
      tmpDir,
    );

    assert.deepEqual(result.written, ['valid.json']);
    assert.equal(fs.existsSync(path.join(tmpDir, 'state.json')), false);
    assert.equal(fs.existsSync(path.join(tmpDir, 'history', 'state.json')), false);
    assert.equal(fs.existsSync(parentSecret), false);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmpDir, 'valid.json'), 'utf8')), { ok: 1 });
  });
});

test('applySyncFiles merges center_category_history.json via mergeRegistryPayloads', async () => {
  await withTempDir(async (tmpDir) => {
    const registryPath = path.join(tmpDir, 'center_category_history.json');
    const existing = {
      schemaVersion: 1,
      centres: { '59431075': { pcId: '59431075', initialCategory: 'godown' } },
      transitions: [
        {
          id: 'tr_existing',
          pcId: '59431075',
          previousCategory: 'godown',
          newCategory: 'society',
          effectiveDate: '2026-12-16',
          status: 'active',
        },
      ],
    };
    fs.writeFileSync(registryPath, JSON.stringify(existing, null, 2), 'utf8');

    const incoming = {
      schemaVersion: 1,
      centres: { '59431056': { pcId: '59431056', initialCategory: 'society' } },
      transitions: [
        {
          id: 'tr_incoming',
          pcId: '59431056',
          previousCategory: 'society',
          newCategory: 'godown',
          effectiveDate: '2026-12-17',
          status: 'active',
        },
      ],
    };

    const result = applySyncFiles({ files: { 'center_category_history.json': incoming } }, tmpDir);
    assert.deepEqual(result.written, ['center_category_history.json']);

    const merged = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
    assert.ok(merged.transitions.some((t) => t.id === 'tr_existing'));
    assert.ok(merged.transitions.some((t) => t.id === 'tr_incoming'));
  });
});

test('applySyncFiles sanitizes control chars and truncates sourceHost to 80 chars', async () => {
  await withTempDir(async (tmpDir) => {
    const dirtyHost = `  host${String.fromCharCode(0, 7, 10, 127)}-name-${'x'.repeat(100)}  `;
    const res1 = applySyncFiles({ sourceHost: dirtyHost, files: { 'a.json': { a: 1 } } }, tmpDir);
    assert.equal(res1.sourceHost.length, 80);
    assert.ok(res1.sourceHost.startsWith('host-name-'));
    assert.equal(
      [...res1.sourceHost].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f),
      false,
    );

    const onlyControl = String.fromCharCode(0, 1, 2, 10, 31, 127);
    const res2 = applySyncFiles({ sourceHost: onlyControl, files: { 'a.json': { a: 2 } } }, tmpDir);
    assert.equal(res2.sourceHost, null);
  });
});

test('applySyncFiles rejects missing or non-object files with statusCode 400 and exposes size constants', async () => {
  assert.equal(MAX_COMPRESSED_SYNC_BYTES, 15 * 1024 * 1024);
  assert.equal(MAX_UNCOMPRESSED_SYNC_BYTES, 50 * 1024 * 1024);

  await withTempDir(async (tmpDir) => {
    assert.throws(
      () => applySyncFiles({}, tmpDir),
      (err) => err instanceof Error && err.statusCode === 400,
    );
    assert.throws(
      () => applySyncFiles({ files: ['a.json'] }, tmpDir),
      (err) => err instanceof Error && err.statusCode === 400,
    );
  });
});

test('authorizeAdminRequest is exported from centerRegistryApi and validates secrets', () => {
  assert.equal(typeof authorizeAdminRequest, 'function');

  const unconfigured = authorizeAdminRequest({ headers: {} }, { authConfigured: false });
  assert.equal(unconfigured.ok, false);
  assert.equal(unconfigured.statusCode, 503);

  const secrets = { authConfigured: true, adminPin: '1234', syncSecret: 'sec-xyz' };
  const bad = authorizeAdminRequest({ headers: { 'x-admin-pin': '0000' } }, secrets);
  assert.equal(bad.ok, false);
  assert.equal(bad.statusCode, 401);

  const okPin = authorizeAdminRequest({ headers: { 'x-admin-pin': '1234' } }, secrets);
  assert.deepEqual(okPin, { ok: true });

  const okBearer = authorizeAdminRequest({ headers: { authorization: 'Bearer sec-xyz' } }, secrets);
  assert.deepEqual(okBearer, { ok: true });
});
