import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createCenterRegistryRouter, mergeRegistryPayloads } from './centerRegistryApi.js';

function startTestServer(router) {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      const handled = await router(req, res);
      if (!handled) {
        res.writeHead(404);
        res.end();
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

test('centerRegistryApi fails closed without auth or when unconfigured, saves & voids with valid PIN', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-reg-'));
  try {
    const routerUnconf = createCenterRegistryRouter({ rootDir: tmpDir, outputDir: tmpDir, env: {} });
    const srv1 = await startTestServer(routerUnconf);
    const port1 = srv1.address().port;
    const res503 = await fetch(`http://127.0.0.1:${port1}/api/center-transitions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pcId: '59431075',
        newCategory: 'society',
        effectiveDate: '2026-12-16',
        reason: 'Full',
        authorizedBy: 'DM',
        authorizationRef: 'ORD-1',
      }),
    });
    assert.equal(res503.status, 503);
    srv1.close();

    const routerAuth = createCenterRegistryRouter({ rootDir: tmpDir, outputDir: tmpDir, env: { ADMIN_PIN: '998877' } });
    const srv2 = await startTestServer(routerAuth);
    const port2 = srv2.address().port;

    const resGet = await fetch(`http://127.0.0.1:${port2}/euparjan/api/center-registry`);
    assert.equal(resGet.status, 200);
    const getBody = await resGet.json();
    assert.equal(getBody.authConfigured, true);
    assert.equal(getBody.registry.transitions.length, 0);

    const res401 = await fetch(`http://127.0.0.1:${port2}/api/center-transitions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': 'wrong' },
      body: JSON.stringify({
        pcId: '59431075',
        newCategory: 'society',
        effectiveDate: '2026-12-16',
        reason: 'Full',
        authorizedBy: 'DM',
        authorizationRef: 'ORD-1',
      }),
    });
    assert.equal(res401.status, 401);

    const resNoop = await fetch(`http://127.0.0.1:${port2}/api/center-transitions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': '998877' },
      body: JSON.stringify({
        pcId: '59431075',
        newCategory: 'godown',
        effectiveDate: '2026-12-16',
        reason: 'Same type',
        authorizedBy: 'DM',
        authorizationRef: 'ORD-1',
      }),
    });
    assert.equal(resNoop.status, 400);

    const resOk = await fetch(`http://127.0.0.1:${port2}/api/center-transitions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': '998877' },
      body: JSON.stringify({
        pcId: '59431075',
        newCategory: 'society',
        effectiveDate: '2026-12-16',
        reason: 'Capacity full',
        authorizedBy: 'DM Betul',
        authorizationRef: 'ORD-2026-10',
      }),
    });
    assert.equal(resOk.status, 200);
    const saved = await resOk.json();
    assert.equal(saved.registry.transitions.length, 1);
    assert.equal(saved.registry.transitions[0].previousCategory, 'godown');
    assert.equal(saved.registry.transitions[0].newCategory, 'society');

    const trId = saved.registry.transitions[0].id;
    const resVoid = await fetch(`http://127.0.0.1:${port2}/api/center-transitions/${trId}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': '998877' },
      body: JSON.stringify({ voidBy: 'DM Betul', voidReason: 'Entered test date' }),
    });
    assert.equal(resVoid.status, 200);
    const voided = await resVoid.json();
    assert.equal(voided.registry.transitions[0].status, 'voided');
    assert.equal(voided.registry.transitions[0].voidInfo.voidReason, 'Entered test date');
    srv2.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mergeRegistryPayloads performs conflict-safe union of centres and transitions preserving voidInfo', () => {
  const existing = {
    schemaVersion: 1,
    centres: { '59431075': { pcId: '59431075', initialCategory: 'godown' } },
    transitions: [
      { id: 'tr1', pcId: '59431075', previousCategory: 'godown', newCategory: 'society', effectiveDate: '2026-12-16', status: 'active' },
      { id: 'tr_remote', pcId: '59431056', previousCategory: 'society', newCategory: 'godown', effectiveDate: '2026-12-17', status: 'active' },
    ],
  };
  const incoming = {
    schemaVersion: 1,
    centres: { '59431075': { pcId: '59431075', initialCategory: 'godown' } },
    transitions: [
      {
        id: 'tr1',
        pcId: '59431075',
        previousCategory: 'godown',
        newCategory: 'society',
        effectiveDate: '2026-12-16',
        status: 'voided',
        voidInfo: { voidedAt: '2026-12-17T08:00:00Z', voidedBy: 'DM', voidReason: 'Fix' },
      },
      { id: 'tr_local', pcId: '59431059', previousCategory: 'society', newCategory: 'godown', effectiveDate: '2026-12-18', status: 'active' },
    ],
  };
  const merged = mergeRegistryPayloads(existing, incoming);
  assert.equal(merged.transitions.length, 3);
  assert.equal(merged.transitions.find((t) => t.id === 'tr1').status, 'voided');
  assert.ok(merged.transitions.some((t) => t.id === 'tr_remote'));
  assert.ok(merged.transitions.some((t) => t.id === 'tr_local'));
});
