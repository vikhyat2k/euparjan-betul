// Data ingestion pipeline
// Exposes a programmatic API for Phase 2 Playwright/Puppeteer automation.
// In Phase 1, this is called internally by the UploadCard component.

import { openDB } from './indexedDB.js';
import { REPORT_TYPES } from '../constants/reportSchemas.js';

const DB_NAME = 'euparjan_db';
const STORE_NAME = 'reports';

/**
 * Store report data in IndexedDB.
 * Called by the Upload Manager UI (Phase 1) or automation script (Phase 2).
 *
 * @param {string} reportType - One of REPORT_TYPES values
 * @param {Array<Object>} data - Array of row objects (already mapped)
 * @param {Object} meta - { uploadedAt: ISO string, filename: string, columnMapping: object }
 */
export async function ingestReportData(reportType, data, meta = {}) {
  if (!Object.values(REPORT_TYPES).includes(reportType)) {
    throw new Error(`Unknown report type: ${reportType}`);
  }
  if (!Array.isArray(data)) {
    throw new Error('Data must be an array of row objects');
  }

  const db = await openDB(DB_NAME, 1, (db) => {
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME, { keyPath: 'reportType' });
    }
  });

  const record = {
    reportType,
    data,
    uploadedAt: meta.uploadedAt || new Date().toISOString(),
    filename: meta.filename || 'unknown',
    columnMapping: meta.columnMapping || {},
    rowCount: data.length,
  };

  const tx = db.transaction(STORE_NAME, 'readwrite');
  await tx.objectStore(STORE_NAME).put(record);
  await tx.done;

  // Notify all useReportData hooks to re-fetch
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('euparjan:data-updated', { detail: { reportType } }));
  }

  return true;
}

/**
 * Get stored report data from IndexedDB.
 * @param {string} reportType
 * @returns {Object|null} { data, uploadedAt, filename, rowCount }
 */
export async function getReportData(reportType) {
  const db = await openDB(DB_NAME, 1, (db) => {
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME, { keyPath: 'reportType' });
    }
  });
  const tx = db.transaction(STORE_NAME, 'readonly');
  const result = await tx.objectStore(STORE_NAME).get(reportType);
  await tx.done;
  return result || null;
}

/**
 * Get all report metadata (without data rows — for freshness indicators).
 */
export async function getAllReportMeta() {
  const db = await openDB(DB_NAME, 1, (db) => {
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME, { keyPath: 'reportType' });
    }
  });
  const tx = db.transaction(STORE_NAME, 'readonly');
  const all = await tx.objectStore(STORE_NAME).getAll();
  await tx.done;
  // Return without data rows for lightweight meta
  return all.map(({ data: _data, ...meta }) => meta);
}

/**
 * Clear a specific report from IndexedDB.
 */
export async function clearReportData(reportType) {
  const db = await openDB(DB_NAME, 1);
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await tx.objectStore(STORE_NAME).delete(reportType);
  await tx.done;

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('euparjan:data-updated', { detail: { reportType } }));
  }
}

/**
 * Clear ALL report data.
 */
export async function clearAllData() {
  const db = await openDB(DB_NAME, 1);
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await tx.objectStore(STORE_NAME).clear();
  await tx.done;

  if (typeof window !== 'undefined') {
    Object.values(REPORT_TYPES).forEach(reportType => {
      window.dispatchEvent(new CustomEvent('euparjan:data-updated', { detail: { reportType } }));
    });
  }
}

// Phase 2: expose globally for Playwright/Puppeteer injection
if (typeof window !== 'undefined') {
  window.euparjanIngest = ingestReportData;
  window.euparjanClear = clearAllData;
  window.euparjanGet = getReportData;
}
