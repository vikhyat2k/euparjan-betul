/**
 * ============================================================
 * E-Uparjan Society-Level Transportation & Transporter Scraper
 * ============================================================
 * Source: frm_rpt_CenterTypeWise_procurD.aspx
 * Selection:
 *   - उपार्जन स्थल का प्रकार: समिति स्तरीय (ddlDistrict = 'S')
 *   - रिपोर्ट का प्रकार: Mode 1 दिनांकवार (#RadioButton2) -> Mode 2 आज तक (#RadioButton3)
 *
 * Incremental & crash-resilient orchestration:
 *   - Enforces atomic PID overlap lock (transport_scrape.lock)
 *   - Fetches #RadioButton3 cumulative parent summary once per run
 *   - Probes Mode 1 (दिनांकवार) when enabled and validates child dates strictly;
 *     falls back seamlessly to Mode 2 (आज तक) if unsupported or dates leak
 *   - Stages every page atomically in transport_scrape_state.json for crash resume
 *   - Enforces all 5 Completeness Gates before committing to society_transport_db.json
 *   - Exports multi-sheet Excel workbook including Society_Day_Wise & Completeness_Status
 * ============================================================
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const XLSX = require('xlsx');
const {
  OUTPUT_DIR,
  log,
  loadUrls,
  navigateWithRetry,
  ensureAuthenticatedSession,
  inspectPortalPage,
  waitForReportReady,
  getReportPageStatus,
  advanceReportPage,
  isReportButtonDisabled,
  launchBrowser,
} = require('./lib/portal_core');
const {
  resolveGridFromDescriptors,
  parseChallanRowsFromGrid,
  getCanonicalGodown,
  hashPageRows,
  verifySocietyCompleteness,
  commitVerifiedSocietySlice,
} = require('./lib/society_transport_db');
const {
  DEFAULT_SYNC_CONFIG,
  loadOrCreateSyncConfig,
  loadOrBootstrapScrapeState,
  saveScrapeStateAtomic,
  acquireScrapeLock,
  releaseScrapeLock,
  evaluateScheduledWindow,
  markSlotAttempted,
  selectTargetDates,
} = require('./lib/transport_scheduler');

const DB_JSON_PATH = path.join(OUTPUT_DIR, 'society_transport_db.json');
const REPORT_XLSX_PATH = path.join(OUTPUT_DIR, 'society_transport_report.xlsx');
const STATE_JSON_PATH = path.join(OUTPUT_DIR, 'transport_scrape_state.json');
const CONFIG_JSON_PATH = path.join(OUTPUT_DIR, 'transport_sync_config.json');
const LOCK_FILE_PATH = path.join(OUTPUT_DIR, 'transport_scrape.lock');
const MAX_DETAIL_PAGES = 50;
const VALID_MODES = new Set(['auto', 'date_filter', 'cumulative']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100 || 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function emptyAuditCounts() {
  return { extracted: 0, updated: 0, duplicate: 0, archived: 0, missed: 0 };
}

function addAuditCounts(base, delta) {
  return {
    extracted: (Number(base?.extracted) || 0) + (Number(delta?.extracted) || 0),
    updated: (Number(base?.updated) || 0) + (Number(delta?.updated) || 0),
    duplicate: (Number(base?.duplicate) || 0) + (Number(delta?.duplicate) || 0),
    archived: (Number(base?.archived) || 0) + (Number(delta?.archived) || 0),
    missed: (Number(base?.missed) || 0) + (Number(delta?.missed) || 0),
  };
}

function subtractAuditCounts(base, delta) {
  return {
    extracted: Math.max(0, (Number(base?.extracted) || 0) - (Number(delta?.extracted) || 0)),
    updated: Math.max(0, (Number(base?.updated) || 0) - (Number(delta?.updated) || 0)),
    duplicate: Math.max(0, (Number(base?.duplicate) || 0) - (Number(delta?.duplicate) || 0)),
    archived: Math.max(0, (Number(base?.archived) || 0) - (Number(delta?.archived) || 0)),
    missed: Math.max(0, (Number(base?.missed) || 0) - (Number(delta?.missed) || 0)),
  };
}

function readJsonSafe(filePath, fallback = null) {
  if (!filePath || !fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch (_) {
      // Ignore cleanup error
    }
    throw err;
  }
}

function loadConfigReadOnly(configPath, overrides = {}) {
  const disk = readJsonSafe(configPath, {}) || {};
  const merged = {
    ...DEFAULT_SYNC_CONFIG,
    ...disk,
    schedule: { ...DEFAULT_SYNC_CONFIG.schedule, ...(disk.schedule || {}), ...(overrides?.schedule || {}) },
    reverification: {
      ...DEFAULT_SYNC_CONFIG.reverification,
      ...(disk.reverification || {}),
      ...(overrides?.reverification || {}),
    },
    execution: { ...DEFAULT_SYNC_CONFIG.execution, ...(disk.execution || {}), ...(overrides?.execution || {}) },
  };
  return merged;
}

function formatIsoAsDmy(dateIso) {
  if (!ISO_DATE_RE.test(String(dateIso || ''))) return '';
  const [y, m, d] = dateIso.split('-');
  return `${d}/${m}/${y}`;
}

function parseCliValueArg(args, index, flagName) {
  const raw = String(args[index] || '').trim();
  const eqPrefix = `--${flagName}=`;
  if (raw.startsWith(eqPrefix)) {
    return { matched: true, value: raw.slice(eqPrefix.length).trim(), nextIndex: index };
  }
  if (raw === `--${flagName}` && index + 1 < args.length) {
    return { matched: true, value: String(args[index + 1] || '').trim(), nextIndex: index + 1 };
  }
  return { matched: false, value: null, nextIndex: index };
}

/**
 * Parses CLI flags for standalone and daemon-scheduled invocations.
 */
function parseScraperCliArgs(argv = process.argv.slice(2)) {
  const args = Array.isArray(argv) ? argv : [];
  const out = {
    headless: false,
    scheduled: false,
    ignoreSchedule: false,
    mode: null,
    date: null,
    from: null,
    to: null,
    reverify: false,
    full: false,
    slotKey: null,
  };

  for (let i = 0; i < args.length; i++) {
    const raw = String(args[i] || '').trim();
    if (!raw) continue;
    if (raw === '--headless') { out.headless = true; continue; }
    if (raw === '--scheduled') { out.scheduled = true; continue; }
    if (raw === '--ignore-schedule' || raw === '--force-transport') { out.ignoreSchedule = true; continue; }
    if (raw === '--reverify') { out.reverify = true; continue; }
    if (raw === '--full') { out.full = true; continue; }

    const slotKeyArg = parseCliValueArg(args, i, 'slot-key');
    if (slotKeyArg.matched) {
      if (slotKeyArg.value) out.slotKey = slotKeyArg.value;
      i = slotKeyArg.nextIndex;
      continue;
    }

    const modeArg = parseCliValueArg(args, i, 'mode');
    if (modeArg.matched) {
      const normalized = modeArg.value.toLowerCase();
      if (VALID_MODES.has(normalized)) out.mode = normalized;
      i = modeArg.nextIndex;
      continue;
    }

    for (const dateKey of ['date', 'from', 'to']) {
      const dateArg = parseCliValueArg(args, i, dateKey);
      if (dateArg.matched) {
        if (ISO_DATE_RE.test(dateArg.value)) out[dateKey] = dateArg.value;
        i = dateArg.nextIndex;
        break;
      }
    }
  }

  return out;
}

/**
 * Finds the SSRS report frame matching predicateFn.
 */
async function findReportAreaFrame(page, predicateFn) {
  for (const fr of page.frames()) {
    const matched = await fr.evaluate(predicateFn).catch(() => false);
    if (matched) return fr;
  }
  return null;
}

async function extractParentRowsFromFrame(reportFrame) {
  return reportFrame.evaluate(() => {
    const trs = Array.from(document.querySelectorAll('table tr'));
    const found = [];
    for (const tr of trs) {
      if (tr.querySelector('table')) continue;
      const text = (tr.innerText || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const cells = Array.from(tr.querySelectorAll('th,td')).map((c) => (c.innerText || '').replace(/\s+/g, ' ').trim());
      if (cells.slice(0, 3).some((c) => /^(Total|Grand Total|योग|कुल)$/i.test(c))) continue;
      const codeMatch = text.match(/(\d{8})(?:\s|$|,|])/);
      if (!codeMatch) continue;
      const tcAnchor = tr.querySelector('a[onclick*="103iT0R0R0x"]');
      const acAnchor = tr.querySelector('a[onclick*="107iT0R0R0x"]');
      const onclick = tcAnchor ? tcAnchor.getAttribute('onclick') || '' : '';
      const actionMatch = onclick.match(/ActionHandler\(\s*'Drillthrough'\s*,\s*'([^']+)'\s*\)/i);
      const socIdx = cells.findIndex((c) => c.includes(codeMatch[1]));
      const socCell = socIdx >= 0 ? cells[socIdx] : text;
      const fallbackTcCell = socIdx >= 0 && cells[socIdx + 4] ? cells[socIdx + 4] : '0';

      found.push({
        pcId: codeMatch[1],
        societyName: socCell,
        expectedTcHcText: tcAnchor ? (tcAnchor.innerText || '').trim() : fallbackTcCell,
        expectedAcText: acAnchor ? (acAnchor.innerText || '').trim() : '0',
        drillthroughAction: actionMatch ? actionMatch[1] : null,
      });
    }
    return found;
  });
}

function normalizeParentRows(extracted, parentPage, byPcId) {
  const parseNum = (s) => parseFloat(String(s || '0').replace(/,/g, '')) || 0;
  for (const item of extracted || []) {
    if (byPcId.has(item.pcId)) continue;
    const expectedTcHcQtl = parseNum(item.expectedTcHcText);
    byPcId.set(item.pcId, {
      pcId: item.pcId,
      societyName: item.societyName,
      expectedTcHcQtl,
      expectedAcQtl: parseNum(item.expectedAcText),
      drillthroughAction: item.drillthroughAction,
      missingDrillthroughLink: expectedTcHcQtl > 0 && !item.drillthroughAction,
      parentPage,
    });
  }
}

async function detectMode1DateControls(page) {
  return page.evaluate(() => {
    const isDetectMarker = 'detectMode1DateControls';
    void isDetectMarker;
    const visibleEnabled = (el) => {
      if (!el || el.disabled) return false;
      const st = window.getComputedStyle(el);
      if (!st || st.display === 'none' || st.visibility === 'hidden') return false;
      return el.offsetWidth > 0 && el.offsetHeight > 0;
    };
    const buildSelector = (el) => {
      if (el.id) return `#${CSS.escape(el.id)}`;
      if (el.name) return `input[name="${el.name.replace(/"/g, '\\"')}"]`;
      return null;
    };
    const allInputs = Array.from(document.querySelectorAll('input')).filter((el) => {
      const t = (el.type || 'text').toLowerCase();
      if (!['text', 'date', 'search'].includes(t)) return false;
      const idOrName = `${el.id || ''} ${el.name || ''}`.toLowerCase();
      if (/currentpage|find|search|reportviewer|zoom/.test(idOrName)) return false;
      return visibleEnabled(el);
    });

    const fromInput =
      allInputs.find((el) => /from|fdate|start|txtfrom/i.test(`${el.id} ${el.name}`)) || allInputs[0] || null;
    const toInput =
      allInputs.find((el) => el !== fromInput && /to|tdate|end|txtto/i.test(`${el.id} ${el.name}`)) ||
      allInputs.find((el) => el !== fromInput) ||
      null;

    if (!fromInput) {
      return { found: false };
    }
    return {
      found: true,
      fromSelector: buildSelector(fromInput),
      toSelector: toInput ? buildSelector(toInput) : buildSelector(fromInput),
      fromType: (fromInput.type || 'text').toLowerCase(),
      toType: ((toInput || fromInput).type || 'text').toLowerCase(),
    };
  });
}

async function setDateInputValue(page, selector, inputType, dateIso) {
  if (!selector) return;
  const targetVal = inputType === 'date' ? dateIso : formatIsoAsDmy(dateIso);
  const loc = page.locator(selector).first();
  const count = await loc.count().catch(() => 0);
  if (count > 0) {
    await page.evaluate(
      ({ sel }) => {
        const el = document.querySelector(sel);
        if (el) el.removeAttribute('readonly');
      },
      { sel: selector }
    ).catch(() => {});
    await loc.fill(targetVal);
  } else {
    await page.evaluate(
      ({ sel, val }) => {
        const el = document.querySelector(sel);
        if (!el) return;
        el.removeAttribute('readonly');
        el.value = val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      },
      { sel: selector, val: targetVal }
    ).catch(() => {});
  }
}

/**
 * Loads the parent CenterTypeWise report filtered to "समिति स्तरीय" and chosen radio mode.
 */
async function loadParentSocietyReport(page, reportUrl, targetParentPage = 1, options = {}) {
  const radioSelector = options.radioSelector || '#RadioButton3';
  const nav = await navigateWithRetry(page, reportUrl, { retries: 2, timeout: 60000, settleMs: 1200 });
  if (!nav.ok) {
    throw new Error(`Navigation failed (${nav.errorReason})`);
  }

  const radio = page.locator(radioSelector).first();
  if (await radio.count()) {
    const isChecked = await radio.isChecked().catch(() => false);
    if (!isChecked) {
      await radio.click();
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(400);
      const radioState = await inspectPortalPage(page);
      if (!radioState.ok) {
        throw new Error(`Session/portal interrupted on period selection (${radioState.errorReason})`);
      }
    }
  }

  await page.selectOption('#ddlDistrict', 'S');
  await page.waitForTimeout(300);

  if (options.dateIso && options.dateControls?.found) {
    await setDateInputValue(page, options.dateControls.fromSelector, options.dateControls.fromType, options.dateIso);
    await setDateInputValue(page, options.dateControls.toSelector, options.dateControls.toType, options.dateIso);
    await page.waitForTimeout(200);
  }

  const btn = page.locator('#Button1').first();
  if (await btn.count()) {
    await btn.click();
    await waitForReportReady(page, 25000);
    const submitState = await inspectPortalPage(page);
    if (!submitState.ok) {
      throw new Error(`Session/portal interrupted submitting parent report (${submitState.errorReason})`);
    }
    await page
      .waitForFunction(
        () =>
          Array.from(document.querySelectorAll('iframe')).length > 0 ||
          Array.from(document.querySelectorAll('table tr')).some((tr) => /\d{8}/.test(tr.innerText || '')),
        { timeout: 20000 }
      )
      .catch(() => {});
    await page.waitForTimeout(1000);
  }

  for (let p = 1; p < targetParentPage; p++) {
    const adv = await advanceReportPage(page, null, { timeoutMs: 25000 });
    if (!adv.moved) {
      throw new Error(`Failed to navigate to parent report page ${targetParentPage} (stopped at page ${p}: ${adv.reason})`);
    }
  }
}

/**
 * Discovers all society rows across all pages of the cumulative (#RadioButton3) CenterTypeWise table.
 */
async function discoverAllSocieties(page, reportUrl) {
  await loadParentSocietyReport(page, reportUrl, 1, { radioSelector: '#RadioButton3' });

  const byPcId = new Map();
  const MAX_PARENT_PAGES = 10;
  for (let parentPage = 1; parentPage <= MAX_PARENT_PAGES; parentPage++) {
    const reportFrame = await findReportAreaFrame(
      page,
      () => Boolean(document.querySelector('a[onclick*="103iT0R0R0x"]')) || /\d{8}/.test(document.body?.innerText || '')
    );
    if (!reportFrame) {
      throw new Error(`Parent SSRS society report frame not found on page ${parentPage}`);
    }

    const extracted = await extractParentRowsFromFrame(reportFrame);
    normalizeParentRows(extracted, parentPage, byPcId);

    const adv = await advanceReportPage(page, reportFrame, { timeoutMs: 20000 });
    if (!adv.moved) {
      if (adv.reason !== 'last_page' && adv.reason !== 'button_disabled') {
        throw new Error(`Parent society pagination failed at page ${parentPage} (${adv.reason})`);
      }
      if (adv.currentPage !== null && adv.totalPages !== null && adv.currentPage < adv.totalPages) {
        throw new Error(`Parent society pagination stopped prematurely at page ${adv.currentPage}/${adv.totalPages}`);
      }
      break;
    }
    if (parentPage === MAX_PARENT_PAGES) {
      throw new Error(`Parent society report exceeded maximum supported pages (${MAX_PARENT_PAGES})`);
    }
  }

  const list = Array.from(byPcId.values());
  if (list.length === 0) {
    throw new Error('Zero society centers discovered on frm_rpt_CenterTypeWise_procurD.aspx');
  }
  return list;
}

/**
 * Extracts raw <table> cell descriptors (preserving rowSpan/colSpan) from the active drill-through page.
 */
async function extractTransportTableDescriptors(page) {
  let dataFrame = null;
  for (let attempt = 0; attempt < 25; attempt++) {
    dataFrame = await findReportAreaFrame(page, () => {
      const txt = document.body?.innerText || '';
      return txt.includes('ट्रक चालान क्रमाँक') || txt.includes('अनाज परिवहन एवं परिवहनकर्ता की जानकारी');
    });
    if (dataFrame) break;
    await page.waitForTimeout(500);
  }
  if (!dataFrame) {
    return { frame: null, descriptors: [] };
  }

  const descriptors = await dataFrame.evaluate(() => {
    const tables = Array.from(document.querySelectorAll('table')).filter((t) => {
      const ownTrs = Array.from(t.children).flatMap((c) =>
        c.tagName === 'TBODY' || c.tagName === 'THEAD' ? Array.from(c.children) : c.tagName === 'TR' ? [c] : []
      );
      return ownTrs.length > 2 && ownTrs.some((tr) => /जहा परिवहन किया गया/.test(tr.innerText || ''));
    });

    const targetTable = tables[tables.length - 1];
    if (!targetTable) return [];

    const trs = Array.from(targetTable.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tr'));
    return trs.map((tr) =>
      Array.from(tr.children)
        .filter((el) => el.tagName === 'TD' || el.tagName === 'TH')
        .map((cell) => ({
          text: (cell.innerText || '').replace(/\s+/g, ' ').trim(),
          rowSpan: parseInt(cell.getAttribute('rowspan') || '1', 10) || 1,
          colSpan: parseInt(cell.getAttribute('colspan') || '1', 10) || 1,
        }))
    );
  });

  return { frame: dataFrame, descriptors };
}

async function openSocietyDrillthroughAndAdvance(page, urls, soc, targetPage = 1, parentOpts = {}) {
  await loadParentSocietyReport(page, urls.CENTER_TYPE_PROC_URL, soc.parentPage, parentOpts);

  let clickedResult = { clicked: false, liveAction: null, reason: 'not_found' };
  const targetPcId = String(soc.pcId || '').trim();
  for (const fr of page.frames()) {
    const rawResult = await fr
      .evaluate(({ pcId, fallbackAction }) => {
        if (pcId) {
          const pcRe = new RegExp(`(?:^|\\D)${pcId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\D|$)`);
          const trs = Array.from(document.querySelectorAll('table tr'));
          for (const tr of trs) {
            if (tr.querySelector('table')) continue;
            const text = (tr.innerText || '').replace(/\s+/g, ' ').trim();
            if (!text || !pcRe.test(text)) continue;
            const tcAnchor = tr.querySelector('a[onclick*="103iT0R0R0x"]');
            if (!tcAnchor) {
              return { clicked: false, liveAction: null, reason: 'row_found_missing_anchor' };
            }
            const onclick = tcAnchor.getAttribute('onclick') || '';
            const liveAction = onclick.includes('103iT0R0R0x') ? onclick.slice(0, 120) : null;
            tcAnchor.click();
            return { clicked: true, liveAction, reason: 'matched_by_pcid' };
          }
          return { clicked: false, liveAction: null, reason: 'pcid_row_not_found' };
        }
        if (fallbackAction) {
          const a = document.querySelector(`a[onclick*="${fallbackAction}"]`);
          if (!a) return { clicked: false, liveAction: null, reason: 'fallback_action_not_found' };
          a.click();
          return { clicked: true, liveAction: fallbackAction, reason: 'matched_by_action' };
        }
        return { clicked: false, liveAction: null, reason: 'no_selector' };
      }, { pcId: targetPcId, fallbackAction: soc.drillthroughAction || null })
      .catch(() => ({ clicked: false, liveAction: null, reason: 'frame_eval_error' }));
    clickedResult =
      typeof rawResult === 'boolean'
        ? {
            clicked: rawResult,
            liveAction: rawResult ? soc.drillthroughAction || null : null,
            reason: rawResult ? 'matched_bool' : 'not_found',
          }
        : rawResult || { clicked: false, liveAction: null, reason: 'empty_result' };
    if (clickedResult.clicked) break;
    if (clickedResult.reason === 'row_found_missing_anchor') break;
  }

  if (!clickedResult.clicked) {
    throw new Error(
      `Drillthrough link not found for ${soc.pcId} (cached=${soc.drillthroughAction || 'none'}, reason=${clickedResult.reason})`
    );
  }

  await waitForReportReady(page, 25000);
  const pageState = await inspectPortalPage(page);
  if (!pageState.ok) {
    throw new Error(`Portal interrupted after drillthrough (${pageState.errorReason})`);
  }

  let activeFrame = null;
  for (let p = 1; p < targetPage; p++) {
    const { frame } = await extractTransportTableDescriptors(page);
    activeFrame = frame;
    const adv = await advanceReportPage(page, frame, { timeoutMs: 25000 });
    if (!adv.moved) {
      const err = new Error(`Failed advancing ${soc.pcId} from page ${p} to ${targetPage} (${adv.reason})`);
      if (targetPage > 1 && (adv.reason === 'last_page' || adv.reason === 'button_disabled')) {
        err.isStagedShift = true;
      }
      throw err;
    }
  }
  return activeFrame;
}

async function extractSingleDetailPage(page, urls, soc, pageNum, runId) {
  const extractedAt = new Date().toISOString();
  const { frame, descriptors } = await extractTransportTableDescriptors(page);
  if (!frame || descriptors.length === 0) {
    throw new Error(`Detail table not rendered on page ${pageNum} for ${soc.pcId}`);
  }

  const grid = resolveGridFromDescriptors(descriptors);
  const challans = parseChallanRowsFromGrid(grid, {
    pcId: soc.pcId,
    societyName: soc.societyName,
    pageNumber: pageNum,
    drillthroughAction: soc.drillthroughAction,
    sourceUrl: urls.CENTER_TYPE_PROC_URL,
    runId,
    extractedAt,
  });

  // Guard against SSRS serving a different society's drillthrough report
  const expectedPcId = String(soc.pcId || '').trim();
  if (/^\d{8}$/.test(expectedPcId)) {
    const mismatched = challans.find((ch) => {
      const m = String(ch?.challanNo || '').trim().match(/^(\d{8})\d+/);
      return m && m[1] !== expectedPcId;
    });
    if (mismatched) {
      const actualPcId = String(mismatched.challanNo || '').trim().slice(0, 8);
      throw new Error(
        `Drillthrough mismatch for ${expectedPcId} on page ${pageNum}: challan ${mismatched.challanNo} belongs to ${actualPcId}`
      );
    }
  }

  const status = await getReportPageStatus(page);
  let hasNext = false;
  if (status.totalPages !== null && status.currentPage !== null) {
    hasNext = status.currentPage < status.totalPages;
  } else {
    const nextPageBtn = page
      .locator('input[title="Next Page"], a[title="Next Page"], [title="Next Page"] input, [title="Next Page"] a')
      .first();
    const disabled = await isReportButtonDisabled(nextPageBtn);
    hasNext = !disabled;
  }

  return {
    frame,
    challans,
    totalPages: status.totalPages || (hasNext ? null : pageNum),
    currentPage: status.currentPage || pageNum,
    hasNext,
  };
}

/**
 * Probes Mode 1 (दिनांकवार / #RadioButton2) for a single target date and validates that every
 * returned child challan strictly matches dateIso before trusting Mode 1 results.
 */
async function detectAndRunMode1ForDate(page, urls, dateIso, runId, existingSocieties = {}, stagedHelper = null) {
  void existingSocieties;
  if (!ISO_DATE_RE.test(String(dateIso || ''))) {
    return { supported: false, reason: 'invalid_date_iso' };
  }

  const nav = await navigateWithRetry(page, urls.CENTER_TYPE_PROC_URL, { retries: 2, timeout: 60000, settleMs: 1200 });
  if (!nav.ok) {
    return { supported: false, reason: `mode1_navigation_failed:${nav.errorReason}` };
  }

  const ddlCount = await page.locator('#ddlDistrict').first().count().catch(() => 0);
  if (ddlCount > 0) {
    await page.selectOption('#ddlDistrict', 'S');
    await page.waitForTimeout(300);
  }

  const radio2 = page.locator('#RadioButton2').first();
  if (!(await radio2.count().catch(() => 0))) {
    return { supported: false, reason: 'mode1_radio_missing' };
  }
  const radio2Visible = await radio2.isVisible().catch(() => false);
  const radio2Enabled = await radio2.isEnabled().catch(() => false);
  if (!radio2Visible || !radio2Enabled) {
    return { supported: false, reason: 'mode1_radio_disabled' };
  }

  if (!(await radio2.isChecked().catch(() => false))) {
    await radio2.click();
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(400);
    const radioState = await inspectPortalPage(page);
    if (!radioState.ok) {
      return { supported: false, reason: `mode1_postback_error:${radioState.errorReason}` };
    }
  }

  const dateControls = await detectMode1DateControls(page);
  if (!dateControls || !dateControls.found) {
    return { supported: false, reason: 'mode1_date_controls_unavailable' };
  }

  await setDateInputValue(page, dateControls.fromSelector, dateControls.fromType, dateIso);
  await setDateInputValue(page, dateControls.toSelector, dateControls.toType, dateIso);
  await page.waitForTimeout(200);

  const submitBtn = page.locator('#Button1').first();
  if (await submitBtn.count().catch(() => 0)) {
    await submitBtn.click();
    await waitForReportReady(page, 25000);
    const submitState = await inspectPortalPage(page);
    if (!submitState.ok) {
      return { supported: false, reason: `mode1_submit_error:${submitState.errorReason}` };
    }
    await page
      .waitForFunction(
        () =>
          Array.from(document.querySelectorAll('iframe')).length > 0 ||
          Array.from(document.querySelectorAll('table tr')).some((tr) => /\d{8}/.test(tr.innerText || '')),
        { timeout: 20000 }
      )
      .catch(() => {});
    await page.waitForTimeout(800);
  }

  const byPcId = new Map();
  const MAX_PARENT_PAGES = 10;
  for (let parentPage = 1; parentPage <= MAX_PARENT_PAGES; parentPage++) {
    const reportFrame = await findReportAreaFrame(
      page,
      () => Boolean(document.querySelector('a[onclick*="103iT0R0R0x"]')) || /\d{8}/.test(document.body?.innerText || '')
    );
    if (!reportFrame) {
      return { supported: false, reason: 'mode1_report_frame_missing' };
    }
    const extracted = await extractParentRowsFromFrame(reportFrame);
    normalizeParentRows(extracted, parentPage, byPcId);

    const adv = await advanceReportPage(page, reportFrame, { timeoutMs: 20000 });
    if (!adv.moved) {
      if (adv.reason !== 'last_page' && adv.reason !== 'button_disabled') {
        return { supported: false, reason: `mode1_parent_pagination_failed:${adv.reason}` };
      }
      break;
    }
  }

  const societies = Array.from(byPcId.values());
  const perSociety = [];
  const parentOpts = { radioSelector: '#RadioButton2', dateIso, dateControls };

  for (const soc of societies) {
    if (soc.missingDrillthroughLink) {
      perSociety.push({
        pcId: soc.pcId,
        societyName: soc.societyName,
        expectedTcHcQtl: soc.expectedTcHcQtl,
        expectedAcQtl: soc.expectedAcQtl,
        pagesScraped: 0,
        totalPages: 0,
        pages: {},
        status: 'failed',
        error: 'missing_drillthrough_link_for_nonzero_qty',
        challans: [],
      });
      continue;
    }

    if (soc.expectedTcHcQtl <= 0 || !soc.drillthroughAction) {
      perSociety.push({
        pcId: soc.pcId,
        societyName: soc.societyName,
        expectedTcHcQtl: soc.expectedTcHcQtl,
        expectedAcQtl: soc.expectedAcQtl,
        pagesScraped: 0,
        totalPages: 0,
        pages: {},
        status: 'skipped_zero_qty',
        challans: [],
      });
      continue;
    }

    const checkpoint = stagedHelper?.getCheckpoint ? stagedHelper.getCheckpoint(dateIso, soc) : null;
    const startPage = checkpoint?.startPage || 1;
    const pagesMap = { ...(checkpoint?.pagesMap || {}) };
    const challanMap = new Map(checkpoint?.challanMap || []);
    let totalPages = checkpoint?.totalPages || 0;
    let paginationStoppedPrematurely = false;

    try {
      let frame = await openSocietyDrillthroughAndAdvance(page, urls, soc, startPage, parentOpts);

      for (let p = startPage; p <= MAX_DETAIL_PAGES; p++) {
        const pageRes = await extractSingleDetailPage(page, urls, soc, p, runId);
        frame = pageRes.frame;

        const invalidDateRow = pageRes.challans.find((ch) => ch.transportDateIso && ch.transportDateIso !== dateIso);
        if (invalidDateRow) {
          return {
            supported: false,
            reason: 'subreport_ignored_date_filter',
            offendingDateIso: invalidDateRow.transportDateIso,
          };
        }

        for (const ch of pageRes.challans) {
          if (!challanMap.has(ch.recordKey)) {
            challanMap.set(ch.recordKey, ch);
          }
        }

        const resolvedTotal = pageRes.totalPages || (pageRes.hasNext ? totalPages : p);
        totalPages = resolvedTotal || p;
        pagesMap[String(p)] = {
          pageNumber: p,
          status: 'PAGE_VERIFIED',
          rowCount: pageRes.challans.length,
          contentHash: hashPageRows(pageRes.challans),
          attempts: 1,
          scrapedAt: new Date().toISOString(),
          error: null,
        };

        if (stagedHelper?.onPageScraped) {
          await stagedHelper.onPageScraped(dateIso, soc, p, totalPages, pageRes.challans, pagesMap);
        }

        if (!pageRes.hasNext) {
          break;
        }
        if (p === MAX_DETAIL_PAGES) {
          paginationStoppedPrematurely = true;
          break;
        }

        const adv = await advanceReportPage(page, frame, { timeoutMs: 25000 });
        if (!adv.moved) {
          if (adv.currentPage !== null && adv.totalPages !== null && adv.currentPage < adv.totalPages) {
            paginationStoppedPrematurely = true;
            throw new Error(`Pagination stopped prematurely at page ${adv.currentPage}/${adv.totalPages}`);
          }
          if (adv.reason === 'last_page' || adv.reason === 'button_disabled') {
            break;
          }
          paginationStoppedPrematurely = true;
          throw new Error(`Pagination stopped unexpectedly at page ${p} (${adv.reason})`);
        }
      }

      perSociety.push({
        pcId: soc.pcId,
        societyName: soc.societyName,
        expectedTcHcQtl: soc.expectedTcHcQtl,
        expectedAcQtl: soc.expectedAcQtl,
        pagesScraped: Object.keys(pagesMap).length,
        totalPages: totalPages || Object.keys(pagesMap).length,
        pages: pagesMap,
        paginationStoppedPrematurely,
        status: 'ok',
        challans: Array.from(challanMap.values()),
      });
    } catch (err) {
      perSociety.push({
        pcId: soc.pcId,
        societyName: soc.societyName,
        expectedTcHcQtl: soc.expectedTcHcQtl,
        expectedAcQtl: soc.expectedAcQtl,
        pagesScraped: Object.keys(pagesMap).length,
        totalPages,
        pages: pagesMap,
        paginationStoppedPrematurely: true,
        status: 'failed',
        error: err.message,
        challans: [],
      });
    }
  }

  return { supported: true, perSociety };
}

/**
 * Creates the default Playwright adapter driving real MP eUparjan SSRS pages via portal_core.js.
 */
function createPlaywrightAdapter(urls, { headless = false, maxDetailPages = MAX_DETAIL_PAGES } = {}) {
  let browser = null;
  let context = null;
  let page = null;
  let activeSocKey = null;
  let activePage = 0;
  let activeFrame = null;
  let activeTotalPages = null;

  async function ensureSession() {
    if (page) return page;
    log('Launching browser for Incremental Society Transport Scraper...');
    browser = await launchBrowser({ headless, args: headless ? [] : ['--start-maximized'] });
    const session = await ensureAuthenticatedSession(browser, urls);
    context = session.context;
    page = session.page;
    return page;
  }

  function resetDrillthroughCursor() {
    activeSocKey = null;
    activePage = 0;
    activeFrame = null;
    activeTotalPages = null;
  }

  return {
    async fetchCumulativeParentSummary() {
      const p = await ensureSession();
      resetDrillthroughCursor();
      return discoverAllSocieties(p, urls.CENTER_TYPE_PROC_URL);
    },

    async probeAndRunMode1Date(dateIso, ctx = {}) {
      const p = await ensureSession();
      resetDrillthroughCursor();
      return detectAndRunMode1ForDate(
        p,
        urls,
        dateIso,
        ctx.runId,
        ctx.existingDb?.societies || {},
        ctx.stagedHelper || null
      );
    },

    async scrapeCumulativeSocietyPage(soc, pageNum, ctx = {}) {
      const p = await ensureSession();
      const socKey = `${soc.pcId}|${soc.drillthroughAction}`;

      try {
        if (activeSocKey === socKey && activePage === pageNum - 1 && pageNum > 1) {
          const adv = await advanceReportPage(p, activeFrame, { timeoutMs: 25000 });
          if (!adv.moved) {
            const err = new Error(`Pagination failed advancing ${soc.pcId} to page ${pageNum} (${adv.reason})`);
            if (adv.reason === 'last_page' || adv.reason === 'button_disabled') {
              err.isStagedShift = true;
            }
            throw err;
          }
        } else {
          resetDrillthroughCursor();
          await openSocietyDrillthroughAndAdvance(p, urls, soc, pageNum, { radioSelector: '#RadioButton3' });
        }

        const pageRes = await extractSingleDetailPage(p, urls, soc, pageNum, ctx.runId || 'tr_run');
        activeSocKey = socKey;
        activePage = pageNum;
        activeFrame = pageRes.frame;
        if (pageRes.totalPages) activeTotalPages = pageRes.totalPages;

        const resolvedTotal = pageRes.totalPages || activeTotalPages || (pageRes.hasNext ? null : pageNum);
        const paginationStoppedPrematurely = pageNum >= maxDetailPages && pageRes.hasNext;

        return {
          challans: pageRes.challans,
          totalPages: resolvedTotal,
          hasNext: pageRes.hasNext,
          paginationStoppedPrematurely,
        };
      } catch (err) {
        resetDrillthroughCursor();
        throw err;
      }
    },

    async close() {
      resetDrillthroughCursor();
      if (context) {
        await context.close().catch(() => {});
        context = null;
      }
      if (browser) {
        await browser.close().catch(() => {});
        browser = null;
      }
      page = null;
    },
  };
}

function getStagedEntriesForUnit(state, prefix) {
  const entries = [];
  for (const [key, val] of Object.entries(state?.stagedPages || {})) {
    if (key.startsWith(prefix) && val && typeof val === 'object') {
      entries.push({ key, ...val });
    }
  }
  return entries.sort((a, b) => (Number(a.pageNumber) || 0) - (Number(b.pageNumber) || 0));
}

function clearStagedEntriesForUnit(state, prefix) {
  if (!state.stagedPages) return;
  for (const key of Object.keys(state.stagedPages)) {
    if (key.startsWith(prefix)) {
      delete state.stagedPages[key];
    }
  }
}

function clearAllStagedEntriesForSociety(state, pcId) {
  if (!state.stagedPages) return;
  const mode2Prefix = `mode2|${pcId}|p`;
  const mode1Segment = `|${pcId}|p`;
  for (const key of Object.keys(state.stagedPages)) {
    if (key.startsWith(mode2Prefix) || (key.startsWith('mode1|') && key.includes(mode1Segment))) {
      delete state.stagedPages[key];
    }
  }
}

function buildResumableUnitState(state, unitPrefix, soc, unitState) {
  const staged = getStagedEntriesForUnit(state, unitPrefix);
  const canAttemptResume = unitState?.status === 'IN_PROGRESS' && staged.length > 0;
  if (!canAttemptResume) {
    if (staged.length > 0) clearStagedEntriesForUnit(state, unitPrefix);
    return { startPage: 1, pagesMap: {}, challanMap: new Map(), totalPages: 0, resumed: false };
  }

  const expectedQty = round2(soc.expectedTcHcQtl);
  const expectedAc = round2(soc.expectedAcQtl);
  const unitQtyMatch = unitState.expectedQtyQtl === undefined || round2(unitState.expectedQtyQtl) === expectedQty;
  const unitAcMatch = unitState.expectedAcQtl === undefined || round2(unitState.expectedAcQtl) === expectedAc;

  let valid = unitQtyMatch && unitAcMatch;
  let expectedPage = 1;
  let stagedTotalPages = Number(unitState.totalPages) || 0;
  const pagesMap = {};
  const challanMap = new Map();

  if (valid) {
    for (const entry of staged) {
      const pNum = Number(entry.pageNumber);
      if (pNum !== expectedPage) {
        valid = false;
        break;
      }
      if (entry.expectedQtyQtl !== undefined && round2(entry.expectedQtyQtl) !== expectedQty) {
        valid = false;
        break;
      }
      if (entry.expectedAcQtl !== undefined && round2(entry.expectedAcQtl) !== expectedAc) {
        valid = false;
        break;
      }
      const rows = Array.isArray(entry.challans) ? entry.challans : [];
      if (entry.contentHash && hashPageRows(rows) !== entry.contentHash) {
        valid = false;
        break;
      }
      if (entry.totalPages) stagedTotalPages = Number(entry.totalPages);
      for (const ch of rows) {
        const key = ch.recordKey || `${ch.pcId || soc.pcId}|${ch.challanNo || ch.issueNo || ''}`;
        if (key && !challanMap.has(key)) challanMap.set(key, { ...ch, recordKey: key });
      }
      pagesMap[String(pNum)] = {
        pageNumber: pNum,
        status: 'PAGE_VERIFIED',
        rowCount: rows.length,
        contentHash: entry.contentHash || hashPageRows(rows),
        attempts: 1,
        scrapedAt: entry.scrapedAt || null,
        error: null,
      };
      expectedPage += 1;
    }
  }

  if (!valid || expectedPage === 1) {
    clearStagedEntriesForUnit(state, unitPrefix);
    return { startPage: 1, pagesMap: {}, challanMap: new Map(), totalPages: 0, resumed: false };
  }

  return {
    startPage: expectedPage,
    pagesMap,
    challanMap,
    totalPages: stagedTotalPages,
    resumed: true,
  };
}

function shouldSkipMode2Society(soc, state, existingDb, cliOptions, cfg) {
  if (cliOptions.full || cliOptions.reverify) return false;

  const pcId = soc.pcId;
  const socState = state?.cumulativeSocieties?.[pcId];
  if (!socState || socState.status !== 'COMPLETE' || socState.reconciled !== true) return false;

  const dbSoc = existingDb?.societies?.[pcId];
  if (!dbSoc || !dbSoc.reconciled || (dbSoc.status !== 'ok' && dbSoc.status !== 'skipped_zero_qty')) {
    return false;
  }

  if (round2(socState.expectedQtyQtl) !== round2(soc.expectedTcHcQtl)) return false;
  if (round2(socState.expectedAcQtl) !== round2(soc.expectedAcQtl)) return false;
  if (round2(dbSoc.parentExpectedQtyQtl) !== round2(soc.expectedTcHcQtl)) return false;
  if (dbSoc.parentExpectedAcQtl !== undefined && round2(dbSoc.parentExpectedAcQtl) !== round2(soc.expectedAcQtl)) {
    return false;
  }

  if (cfg.reverification.reverifyPendingAcDates !== false) {
    const hasPendingAc = (existingDb?.challans || []).some(
      (ch) => String(ch?.pcId || '') === pcId && !String(ch?.acNoteNo || '').trim() && (Number(ch?.acceptedQtyQtl) || 0) <= 0
    );
    if (hasPendingAc) return false;
  }

  for (const dateEntry of Object.values(state?.dates || {})) {
    const dSoc = dateEntry?.societies?.[pcId];
    if (dSoc && ['STALE_REVERIFY', 'FAILED', 'IN_PROGRESS', 'PENDING', 'PARTIAL'].includes(dSoc.status)) {
      return false;
    }
  }

  return true;
}

function recordFailedSocietyInDb(db, soc, { runId, startedAt, finishedAt, sourceUrl, error, audit = null }) {
  const prev = db && typeof db === 'object' ? db : {};
  const societies = { ...(prev.societies || {}) };
  const prevSoc = societies[soc.pcId] || {};
  const priorForPc = (prev.challans || []).filter((c) => String(c?.pcId || '') === soc.pcId);
  const status = priorForPc.length > 0 ? 'stale_retained' : 'failed';
  const failAudit = addAuditCounts(emptyAuditCounts(), audit);

  societies[soc.pcId] = {
    ...prevSoc,
    pcId: soc.pcId,
    name: soc.societyName || prevSoc.name || soc.pcId,
    parentExpectedQtyQtl: round2(soc.expectedTcHcQtl ?? prevSoc.parentExpectedQtyQtl ?? 0),
    parentExpectedAcQtl: round2(soc.expectedAcQtl ?? prevSoc.parentExpectedAcQtl ?? 0),
    reconciled: false,
    status,
    error: error || 'extraction_failed',
    lastAttemptAt: finishedAt,
    lastRunId: runId,
  };

  const societyValues = Object.values(societies);
  const anyComplete = societyValues.some((s) => s.status === 'ok' || s.status === 'skipped_zero_qty');
  const derivedRunStatus = anyComplete ? 'partial' : 'failed';

  const failEntry = {
    pcId: soc.pcId,
    societyName: societies[soc.pcId].name,
    status,
    pagesScraped: 0,
    challanCount: priorForPc.length,
    expectedQtyQtl: round2(soc.expectedTcHcQtl || 0),
    extractedQtyQtl: round2(prevSoc.extractedQtyQtl || priorForPc.reduce((s, c) => s + (Number(c.quantityQtl) || 0), 0)),
    reconciled: false,
    audit: failAudit,
    error: error || 'extraction_failed',
  };

  const prevLogs = Array.isArray(prev.extractionLogs) ? [...prev.extractionLogs] : [];
  const lastIdx = prevLogs.length - 1;
  const lastLog = lastIdx >= 0 ? prevLogs[lastIdx] : null;
  if (runId && lastLog && lastLog.runId === runId) {
    const results = Array.isArray(lastLog.perSocietyResults) ? [...lastLog.perSocietyResults] : [];
    const idx = results.findIndex((r) => String(r.pcId) === soc.pcId);
    let mergedAudit = addAuditCounts(emptyAuditCounts(), lastLog.audit);
    if (idx >= 0) {
      if (results[idx].audit) {
        mergedAudit = subtractAuditCounts(mergedAudit, results[idx].audit);
      }
      results[idx] = failEntry;
    } else {
      results.push(failEntry);
    }
    mergedAudit = addAuditCounts(mergedAudit, failAudit);
    const succeededCount = results.filter((r) => r.status === 'ok' || r.status === 'skipped_zero_qty').length;
    prevLogs[lastIdx] = {
      ...lastLog,
      finishedAt,
      status: derivedRunStatus,
      societiesAttempted: results.length,
      societiesSucceeded: succeededCount,
      societiesFailed: results.length - succeededCount,
      audit: mergedAudit,
      perSocietyResults: results,
    };
  } else {
    prevLogs.push({
      runId,
      startedAt,
      finishedAt,
      status: derivedRunStatus,
      sourceUrl,
      societiesAttempted: 1,
      societiesSucceeded: 0,
      societiesFailed: 1,
      totalChallans: (prev.challans || []).length,
      newTrucksCount: 0,
      newTruckVehicles: [],
      audit: failAudit,
      perSocietyResults: [failEntry],
    });
  }

  return {
    ...prev,
    metadata: {
      schemaVersion: '1.1.0',
      season: 'KMS 2026-27',
      district: prev.metadata?.district || 'बैतूल (Betul)',
      sourceUrl: sourceUrl || prev.metadata?.sourceUrl || '',
      centerType: 'समिति स्तरीय',
      reportType: 'आज तक',
      ...(prev.metadata || {}),
      lastRunId: runId,
      lastExtractedAt: finishedAt,
      status: derivedRunStatus,
      reconciledAll: false,
      counts: {
        transporters: (prev.transporters || []).length,
        dates: (prev.dailySummary || []).length,
        vehicles: Object.keys(prev.truckMaster || {}).length,
        godowns: 0,
        ...(prev.metadata?.counts || {}),
        societies: societyValues.length,
        challans: (prev.challans || []).length,
      },
    },
    societies,
    transporters: Array.isArray(prev.transporters) ? prev.transporters : [],
    truckMaster: prev.truckMaster && typeof prev.truckMaster === 'object' ? prev.truckMaster : {},
    challans: Array.isArray(prev.challans) ? prev.challans : [],
    archivedChallans: Array.isArray(prev.archivedChallans) ? prev.archivedChallans : [],
    dailySummary: Array.isArray(prev.dailySummary) ? prev.dailySummary : [],
    extractionLogs: prevLogs.slice(-30),
  };
}

function projectSocietyDatesInState(state, db, soc, details) {
  const {
    status,
    modeUsed,
    totalPages = 0,
    pagesCompleted = 0,
    lastCheckpointPage = 0,
    retryCount = 0,
    lastError = null,
    finishedAt,
    queuedDates = [],
    dateScopedOnly = null,
  } = details;

  if (!state.dates) state.dates = {};
  const socChallans = (db?.challans || []).filter((c) => String(c?.pcId || '') === soc.pcId);
  const byDate = new Map();
  for (const ch of socChallans) {
    const d = String(ch?.transportDateIso || '').trim();
    if (!ISO_DATE_RE.test(d)) continue;
    if (dateScopedOnly && d !== dateScopedOnly) continue;
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(ch);
  }

  const datesToTouch = new Set(byDate.keys());
  if (dateScopedOnly) {
    datesToTouch.add(dateScopedOnly);
  } else {
    for (const [d, dEntry] of Object.entries(state.dates)) {
      if (dEntry?.societies?.[soc.pcId]) datesToTouch.add(d);
    }
    if (status === 'FAILED') {
      for (const qd of queuedDates) datesToTouch.add(qd);
    }
  }

  for (const d of datesToTouch) {
    if (!state.dates[d]) {
      state.dates[d] = {
        dateIso: d,
        status: 'PENDING',
        sourceMode: modeUsed,
        hasPendingAc: false,
        pendingAcChallans: 0,
        lastRunId: null,
        lastVerifiedAt: null,
        societies: {},
      };
    }
    if (!state.dates[d].societies) state.dates[d].societies = {};

    const list = byDate.get(d) || [];
    const dayQty = round2(list.reduce((acc, c) => acc + (Number(c.quantityQtl) || 0), 0));
    const dayAc = round2(list.reduce((acc, c) => acc + (Number(c.acceptedQtyQtl) || 0), 0));
    const prevEntry = state.dates[d].societies[soc.pcId] || {};

    state.dates[d].societies[soc.pcId] = {
      ...prevEntry,
      pcId: soc.pcId,
      societyName: soc.societyName || prevEntry.societyName || soc.pcId,
      status,
      sourceMode: modeUsed,
      expectedQtyQtl: status === 'COMPLETE' ? dayQty : round2(prevEntry.expectedQtyQtl ?? dayQty),
      expectedAcQtl: status === 'COMPLETE' ? dayAc : round2(prevEntry.expectedAcQtl ?? dayAc),
      extractedQtyQtl: dayQty,
      extractedAcQtl: dayAc,
      challanCount: list.length,
      reconciled: status === 'COMPLETE',
      totalPages,
      pagesCompleted,
      lastCheckpointPage,
      retryCount,
      lastError,
      lastVerifiedAt: status === 'COMPLETE' ? finishedAt : prevEntry.lastVerifiedAt || null,
    };
  }
}

function recomputeDateRollups(
  state,
  db,
  {
    runId,
    modeUsed,
    finishedAt,
    targetDates = [],
    runMissedCount = 0,
    cumulativeSummaryCount = null,
    mode1VerifiedDates = [],
  }
) {
  if (!state.dates) state.dates = {};
  const challansByDate = new Map();
  for (const ch of db?.challans || []) {
    const d = String(ch?.transportDateIso || '').trim();
    if (!ISO_DATE_RE.test(d)) continue;
    if (!challansByDate.has(d)) challansByDate.set(d, []);
    challansByDate.get(d).push(ch);
  }

  for (const d of targetDates) {
    if (!ISO_DATE_RE.test(d)) continue;
    if (!state.dates[d]) {
      state.dates[d] = {
        dateIso: d,
        status: 'PENDING',
        sourceMode: modeUsed,
        hasPendingAc: false,
        pendingAcChallans: 0,
        lastRunId: runId,
        lastVerifiedAt: null,
        societies: {},
      };
    }
  }

  const cumEntries = Object.values(state.cumulativeSocieties || {});
  const anyCumIncomplete = cumEntries.some((s) => s && s.status !== 'COMPLETE');
  const coversAllCumulative = cumulativeSummaryCount === null || cumEntries.length >= cumulativeSummaryCount;
  const allCumComplete =
    cumEntries.length > 0 &&
    (cumulativeSummaryCount === null || cumulativeSummaryCount > 0) &&
    coversAllCumulative &&
    !anyCumIncomplete;
  const anyCumFailed = cumEntries.some((s) => s && (s.status === 'FAILED' || s.status === 'IN_PROGRESS'));

  for (const [d, entry] of Object.entries(state.dates)) {
    const dayChallans = challansByDate.get(d) || [];
    const pendingAcCount = dayChallans.filter(
      (c) => !String(c?.acNoteNo || '').trim() && (Number(c?.acceptedQtyQtl) || 0) <= 0
    ).length;

    const socEntries = Object.values(entry.societies || {});
    const anyFailed = socEntries.some((s) => s.status === 'FAILED' || s.status === 'IN_PROGRESS');
    const anyStale = socEntries.some((s) => ['STALE_REVERIFY', 'PENDING', 'PARTIAL'].includes(s.status));
    const anyComplete = socEntries.some((s) => s.status === 'COMPLETE');
    const isMode1VerifiedDate = modeUsed === 'mode1_date_filter' && mode1VerifiedDates.includes(d);
    const emptyCumulative =
      !isMode1VerifiedDate &&
      ((cumulativeSummaryCount !== null && cumulativeSummaryCount === 0) ||
        (cumulativeSummaryCount === null && cumEntries.length === 0));

    let rolledStatus = entry.status || 'PENDING';
    if (emptyCumulative) {
      if (anyFailed || anyStale) {
        rolledStatus = anyComplete ? 'PARTIAL' : anyFailed ? 'FAILED' : 'STALE_REVERIFY';
      } else if (rolledStatus === 'COMPLETE') {
        rolledStatus = 'PENDING';
      }
    } else if (runMissedCount > 0 || anyFailed || anyStale || anyCumIncomplete || (!isMode1VerifiedDate && !coversAllCumulative)) {
      if (anyComplete) {
        rolledStatus = 'PARTIAL';
      } else if (anyFailed || (socEntries.length === 0 && anyCumFailed && rolledStatus === 'COMPLETE')) {
        rolledStatus = 'FAILED';
      } else if (anyStale) {
        rolledStatus = 'STALE_REVERIFY';
      } else if (rolledStatus === 'COMPLETE') {
        rolledStatus = 'PARTIAL';
      }
    } else if (socEntries.length > 0 || (targetDates.includes(d) && (allCumComplete || isMode1VerifiedDate))) {
      rolledStatus = 'COMPLETE';
    }

    state.dates[d] = {
      ...entry,
      dateIso: d,
      status: rolledStatus,
      sourceMode: entry.sourceMode || modeUsed,
      hasPendingAc: pendingAcCount > 0,
      pendingAcChallans: pendingAcCount,
      lastRunId: runId,
      lastVerifiedAt: rolledStatus === 'COMPLETE' ? finishedAt : entry.lastVerifiedAt || null,
    };
  }
}

async function fetchPagesWithRetries({
  soc,
  startPage,
  initialPagesMap,
  initialChallanMap,
  initialTotalPages,
  maxRetries,
  retryBackoffMs,
  maxDetailPages,
  fetchPageFn,
  onPageStaged,
}) {
  const pagesMap = { ...initialPagesMap };
  const challanMap = new Map(initialChallanMap);
  let totalPages = initialTotalPages || 0;
  let paginationStoppedPrematurely = false;
  let totalRetryCount = 0;

  for (let p = startPage; p <= maxDetailPages; p++) {
    let pageRes = null;
    let lastErr = null;
    let pageAttempts = 0;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      pageAttempts = attempt;
      try {
        pageRes = await fetchPageFn(soc, p);
        break;
      } catch (err) {
        if (err?.isStagedShift) {
          throw err;
        }
        lastErr = err;
        totalRetryCount += 1;
        if (attempt < maxRetries) {
          const waitMs = Number(retryBackoffMs[Math.min(attempt - 1, retryBackoffMs.length - 1)]) || 50;
          await sleep(waitMs);
        }
      }
    }

    if (!pageRes) {
      const err = new Error(lastErr?.message || `page_${p}_failed`);
      err.retryCount = totalRetryCount;
      err.lastCompletedPage = p - 1;
      throw err;
    }

    if (
      startPage > 1 &&
      pageRes.totalPages &&
      ((initialTotalPages > 0 && Number(pageRes.totalPages) !== initialTotalPages) || Number(pageRes.totalPages) < p)
    ) {
      const shiftErr = new Error(`staged_total_pages_shifted:${initialTotalPages}->${pageRes.totalPages}`);
      shiftErr.isStagedShift = true;
      throw shiftErr;
    }

    const rows = Array.isArray(pageRes.challans) ? pageRes.challans : [];
    for (const ch of rows) {
      const key = ch.recordKey || `${ch.pcId || soc.pcId}|${ch.challanNo || ch.issueNo || ''}`;
      if (key && !challanMap.has(key)) {
        challanMap.set(key, { ...ch, recordKey: key });
      }
    }

    if (pageRes.paginationStoppedPrematurely) {
      paginationStoppedPrematurely = true;
    }

    const resolvedTotal = Number(pageRes.totalPages) || (pageRes.hasNext ? totalPages : p);
    if (resolvedTotal > 0) totalPages = resolvedTotal;

    const pageTimestamp = new Date().toISOString();
    const contentHash = hashPageRows(rows);
    pagesMap[String(p)] = {
      pageNumber: p,
      status: 'PAGE_VERIFIED',
      rowCount: rows.length,
      contentHash,
      attempts: pageAttempts,
      scrapedAt: pageTimestamp,
      error: null,
    };

    if (onPageStaged) {
      await onPageStaged({
        pageNumber: p,
        totalPages: totalPages || p,
        challans: rows,
        contentHash,
        pagesMap,
        retryCount: totalRetryCount,
        scrapedAt: pageTimestamp,
      });
    }

    if (!pageRes.hasNext) {
      break;
    }
    if (p === maxDetailPages) {
      paginationStoppedPrematurely = true;
      break;
    }
  }

  return {
    pagesMap,
    challanMap,
    totalPages: totalPages || Object.keys(pagesMap).length,
    paginationStoppedPrematurely,
    retryCount: totalRetryCount,
  };
}

function persistFailedSocietyOutcome({
  currentDb,
  state,
  soc,
  runId,
  startedAt,
  finishedAt,
  sourceUrl,
  errMsg,
  modeUsed,
  resolvedPaths,
  queuedDates = [],
  dateScopedOnly = null,
  totalPages = 0,
  pagesCompleted = 0,
  lastCheckpointPage = 0,
  retryCount = 0,
  updateCumulativeState = false,
  audit = null,
}) {
  const nextDb = recordFailedSocietyInDb(currentDb, soc, {
    runId,
    startedAt,
    finishedAt,
    sourceUrl,
    error: errMsg,
    audit,
  });
  writeJsonAtomic(resolvedPaths.dbPath, nextDb);

  if (updateCumulativeState) {
    const prevCum = state.cumulativeSocieties?.[soc.pcId] || {};
    state.cumulativeSocieties[soc.pcId] = {
      ...prevCum,
      pcId: soc.pcId,
      societyName: soc.societyName,
      status: lastCheckpointPage > 0 ? 'IN_PROGRESS' : 'FAILED',
      expectedQtyQtl: round2(soc.expectedTcHcQtl),
      expectedAcQtl: round2(soc.expectedAcQtl),
      reconciled: false,
      pagesCompleted,
      lastCheckpointPage,
      retryCount,
      lastError: errMsg,
    };
  }

  projectSocietyDatesInState(state, nextDb, soc, {
    status: 'FAILED',
    modeUsed,
    totalPages,
    pagesCompleted,
    lastCheckpointPage,
    retryCount,
    lastError: errMsg,
    finishedAt,
    queuedDates,
    dateScopedOnly,
  });
  saveScrapeStateAtomic(resolvedPaths.statePath, state);
  return nextDb;
}

async function runMode1DateQueue({
  activeAdapter,
  queuedDates,
  state,
  currentDb,
  cumulativeByPc,
  cumulativeSummary,
  cfg,
  runId,
  startedAt,
  sourceUrl,
  resolvedPaths,
}) {
  let db = currentDb;
  let dbMutated = false;
  let modeUsed = 'mode1_date_filter';
  let fallbackReason = null;
  const societyOutcomeMap = new Map();
  const perSocietyAuditMap = new Map();
  const mode1VerifiedDates = [];

  if (typeof activeAdapter.probeAndRunMode1Date !== 'function') {
    return {
      db,
      dbMutated,
      modeUsed: 'mode2_cumulative_fallback',
      fallbackReason: 'mode1_not_supported',
      societyOutcomeMap,
      mode1VerifiedDates,
    };
  }

  for (const dateIso of queuedDates) {
    const stagedHelper = {
      getCheckpoint: (dIso, soc) => {
        const unitPrefix = `mode1|${dIso}|${soc.pcId}|p`;
        const unitState = state.dates?.[dIso]?.societies?.[soc.pcId];
        return buildResumableUnitState(state, unitPrefix, soc, unitState);
      },
      onPageScraped: async (dIso, soc, pageNum, totalPages, pageChallans, pagesMap) => {
        const key = `mode1|${dIso}|${soc.pcId}|p${pageNum}`;
        const nowIso = new Date().toISOString();
        state.stagedPages[key] = {
          runId,
          mode: 'mode1_date_filter',
          pcId: soc.pcId,
          dateIso: dIso,
          expectedQtyQtl: round2(soc.expectedTcHcQtl),
          expectedAcQtl: round2(soc.expectedAcQtl),
          pageNumber: pageNum,
          totalPages,
          challans: pageChallans,
          contentHash: hashPageRows(pageChallans),
          scrapedAt: nowIso,
        };
        if (!state.dates[dIso]) {
          state.dates[dIso] = { dateIso: dIso, status: 'IN_PROGRESS', sourceMode: 'mode1_date_filter', societies: {} };
        }
        if (!state.dates[dIso].societies) state.dates[dIso].societies = {};
        state.dates[dIso].societies[soc.pcId] = {
          ...(state.dates[dIso].societies[soc.pcId] || {}),
          pcId: soc.pcId,
          societyName: soc.societyName,
          status: 'IN_PROGRESS',
          sourceMode: 'mode1_date_filter',
          expectedQtyQtl: round2(soc.expectedTcHcQtl),
          expectedAcQtl: round2(soc.expectedAcQtl),
          totalPages,
          pagesCompleted: Object.keys(pagesMap).length,
          lastCheckpointPage: pageNum,
          pages: pagesMap,
        };
        state.activeCheckpoint = {
          status: 'running',
          runId,
          mode: 'mode1_date_filter',
          scopeKey: `mode1|${dIso}|${soc.pcId}`,
          currentDateIso: dIso,
          currentPcId: soc.pcId,
          lastCompletedPage: pageNum,
          updatedAt: nowIso,
        };
        saveScrapeStateAtomic(resolvedPaths.statePath, state);
      },
    };

    let m1Res;
    try {
      m1Res = await activeAdapter.probeAndRunMode1Date(dateIso, {
        runId,
        state,
        existingDb: db,
        cumulativeSummary,
        cfg,
        stagedHelper,
      });
    } catch (err) {
      clearStagedEntriesForUnit(state, 'mode1|');
      saveScrapeStateAtomic(resolvedPaths.statePath, state);
      throw err;
    }

    if (!m1Res || m1Res.supported === false) {
      fallbackReason = m1Res?.reason || 'mode1_unsupported';
      modeUsed = 'mode2_cumulative_fallback';
      clearStagedEntriesForUnit(state, 'mode1|');
      state.portalCapabilities = {
        mode1Supported: false,
        lastCheckedAt: new Date().toISOString(),
        fallbackReason,
      };
      saveScrapeStateAtomic(resolvedPaths.statePath, state);
      break;
    }

    state.portalCapabilities = {
      mode1Supported: true,
      lastCheckedAt: new Date().toISOString(),
      fallbackReason: null,
    };

    const perSocList = m1Res.perSociety || [];
    let dateFailed = 0;
    for (const socRes of perSocList) {
      const pcId = socRes.pcId;
      const nowIso = new Date().toISOString();
      const priorForPc = (db?.challans || []).filter((c) => String(c?.pcId || '') === pcId);
      const priorForDate = priorForPc.filter((c) => c.transportDateIso === dateIso);
      const prevDateExpected =
        state.dates?.[dateIso]?.societies?.[pcId]?.expectedQtyQtl ??
        round2(priorForDate.reduce((s, c) => s + (Number(c.quantityQtl) || 0), 0));

      if (socRes.status === 'failed') {
        dateFailed += 1;
        societyOutcomeMap.set(pcId, 'failed');
        db = persistFailedSocietyOutcome({
          currentDb: db,
          state,
          soc: socRes,
          runId,
          startedAt,
          finishedAt: nowIso,
          sourceUrl,
          errMsg: socRes.error,
          modeUsed: 'mode1_date_filter',
          resolvedPaths,
          dateScopedOnly: dateIso,
          totalPages: socRes.totalPages || 0,
          pagesCompleted: socRes.pagesScraped || 0,
          lastCheckpointPage: socRes.pagesScraped || 0,
        });
        dbMutated = true;
        continue;
      }

      const verification = verifySocietyCompleteness({
        expectedQtyQtl: socRes.expectedTcHcQtl,
        prevExpectedQtyQtl: prevDateExpected,
        expectedAcQtl: socRes.expectedAcQtl,
        extractedChallans: socRes.challans || [],
        priorChallans: priorForDate,
        pages: socRes.pages || {},
        totalPages: socRes.totalPages || 0,
        paginationStoppedPrematurely: Boolean(socRes.paginationStoppedPrematurely),
      });

      if (!verification.passed) {
        dateFailed += 1;
        societyOutcomeMap.set(pcId, 'failed');
        const missedAudit = { ...emptyAuditCounts(), missed: verification.diff?.counts?.missed || 0 };
        const socAuditOnFail = addAuditCounts(perSocietyAuditMap.get(pcId), missedAudit);
        perSocietyAuditMap.set(pcId, socAuditOnFail);
        db = persistFailedSocietyOutcome({
          currentDb: db,
          state,
          soc: socRes,
          runId,
          startedAt,
          finishedAt: nowIso,
          sourceUrl,
          errMsg: `completeness_gate_failed:${verification.gateFailures.join(',')}`,
          modeUsed: 'mode1_date_filter',
          resolvedPaths,
          dateScopedOnly: dateIso,
          totalPages: socRes.totalPages || 0,
          pagesCompleted: verification.pagesCompleted,
          audit: socAuditOnFail,
        });
        dbMutated = true;
        continue;
      }

      const otherDateChallans = priorForPc.filter((c) => c.transportDateIso !== dateIso);
      const combinedChallans = [...otherDateChallans, ...(socRes.challans || [])];
      const cumParent = cumulativeByPc.get(pcId);
      const commitExpectedTcHc = cumParent ? cumParent.expectedTcHcQtl : socRes.expectedTcHcQtl;
      const commitExpectedAc = cumParent ? cumParent.expectedAcQtl : socRes.expectedAcQtl;
      const cumulativeSocAudit = addAuditCounts(perSocietyAuditMap.get(pcId), verification.diff.counts);
      perSocietyAuditMap.set(pcId, cumulativeSocAudit);

      db = commitVerifiedSocietySlice(
        db,
        {
          pcId,
          societyName: socRes.societyName,
          challans: combinedChallans,
          archived: verification.diff.archived,
          expectedTcHcQtl: commitExpectedTcHc,
          expectedAcQtl: commitExpectedAc,
          pagesScraped: socRes.pagesScraped || socRes.totalPages || 0,
          audit: cumulativeSocAudit,
          status: round2(commitExpectedTcHc) === 0 && combinedChallans.length === 0 ? 'skipped_zero_qty' : 'ok',
        },
        { runId, startedAt, finishedAt: nowIso, sourceUrl }
      );
      writeJsonAtomic(resolvedPaths.dbPath, db);
      dbMutated = true;
      clearStagedEntriesForUnit(state, `mode1|${dateIso}|${pcId}|p`);

      const dbSoc = db.societies[pcId];
      state.cumulativeSocieties[pcId] = {
        ...(state.cumulativeSocieties[pcId] || {}),
        pcId,
        societyName: socRes.societyName,
        status: dbSoc?.reconciled ? 'COMPLETE' : 'STALE_REVERIFY',
        expectedQtyQtl: round2(commitExpectedTcHc),
        expectedAcQtl: round2(commitExpectedAc),
        extractedQtyQtl: dbSoc?.extractedQtyQtl ?? 0,
        extractedAcQtl: dbSoc?.extractedAcQtl ?? 0,
        reconciled: Boolean(dbSoc?.reconciled),
        lastVerifiedAt: nowIso,
      };

      projectSocietyDatesInState(state, db, socRes, {
        status: 'COMPLETE',
        modeUsed: 'mode1_date_filter',
        totalPages: socRes.totalPages || 0,
        pagesCompleted: verification.pagesCompleted,
        lastCheckpointPage: socRes.totalPages || verification.pagesCompleted,
        finishedAt: nowIso,
        dateScopedOnly: dateIso,
      });
      saveScrapeStateAtomic(resolvedPaths.statePath, state);
      if (!societyOutcomeMap.has(pcId)) {
        societyOutcomeMap.set(pcId, 'ok');
      }
    }

    if (dateFailed === 0 && (perSocList.length > 0 || (cumulativeSummary || []).length > 0)) {
      mode1VerifiedDates.push(dateIso);
    }
  }

  return { db, dbMutated, modeUsed, fallbackReason, societyOutcomeMap, mode1VerifiedDates };
}

async function runMode2SingleSociety({
  activeAdapter,
  soc,
  state,
  currentDb,
  queuedDates,
  modeUsed,
  cfg,
  runId,
  startedAt,
  sourceUrl,
  resolvedPaths,
  maxRetries,
  retryBackoffMs,
  maxDetailPages,
}) {
  const pcId = soc.pcId;
  const unitPrefix = `mode2|${pcId}|p`;
  const priorForPc = (currentDb?.challans || []).filter((c) => String(c?.pcId || '') === pcId);
  const prevSocDb = currentDb?.societies?.[pcId];
  const prevExpectedQtyQtl =
    prevSocDb?.parentExpectedQtyQtl !== undefined && prevSocDb?.parentExpectedQtyQtl !== null
      ? prevSocDb.parentExpectedQtyQtl
      : round2(priorForPc.reduce((s, c) => s + (Number(c.quantityQtl) || 0), 0));

  if (soc.missingDrillthroughLink) {
    const nowIso = new Date().toISOString();
    const nextDb = persistFailedSocietyOutcome({
      currentDb,
      state,
      soc,
      runId,
      startedAt,
      finishedAt: nowIso,
      sourceUrl,
      errMsg: 'missing_drillthrough_link_for_nonzero_qty',
      modeUsed,
      resolvedPaths,
      queuedDates,
      updateCumulativeState: true,
    });
    return { db: nextDb, dbMutated: true, succeeded: false, auditDelta: emptyAuditCounts() };
  }

  if (soc.expectedTcHcQtl <= 0) {
    const nowIso = new Date().toISOString();
    const verification = verifySocietyCompleteness({
      expectedQtyQtl: 0,
      prevExpectedQtyQtl,
      expectedAcQtl: soc.expectedAcQtl,
      extractedChallans: [],
      priorChallans: priorForPc,
      pages: {},
      totalPages: 0,
      paginationStoppedPrematurely: false,
    });
    if (!verification.passed) {
      const missedAudit = { ...emptyAuditCounts(), missed: verification.diff?.counts?.missed || 0 };
      const nextDb = persistFailedSocietyOutcome({
        currentDb,
        state,
        soc,
        runId,
        startedAt,
        finishedAt: nowIso,
        sourceUrl,
        errMsg: `completeness_gate_failed:${verification.gateFailures.join(',')}`,
        modeUsed,
        resolvedPaths,
        queuedDates,
        updateCumulativeState: true,
        audit: missedAudit,
      });
      return { db: nextDb, dbMutated: true, succeeded: false, auditDelta: missedAudit };
    }

    clearAllStagedEntriesForSociety(state, pcId);
    const nextDb = commitVerifiedSocietySlice(
      currentDb,
      {
        pcId,
        societyName: soc.societyName,
        challans: [],
        archived: verification.diff.archived,
        expectedTcHcQtl: 0,
        expectedAcQtl: soc.expectedAcQtl,
        pagesScraped: 0,
        audit: verification.diff.counts,
        status: 'skipped_zero_qty',
      },
      { runId, startedAt, finishedAt: nowIso, sourceUrl }
    );
    writeJsonAtomic(resolvedPaths.dbPath, nextDb);
    state.cumulativeSocieties[pcId] = {
      pcId,
      societyName: soc.societyName,
      status: 'COMPLETE',
      expectedQtyQtl: 0,
      expectedAcQtl: round2(soc.expectedAcQtl),
      extractedQtyQtl: 0,
      extractedAcQtl: 0,
      reconciled: true,
      totalPages: 0,
      pagesCompleted: 0,
      lastCheckpointPage: 0,
      retryCount: 0,
      lastError: null,
      lastVerifiedAt: nowIso,
      pages: {},
    };
    projectSocietyDatesInState(state, nextDb, soc, {
      status: 'COMPLETE',
      modeUsed,
      totalPages: 0,
      pagesCompleted: 0,
      lastCheckpointPage: 0,
      finishedAt: nowIso,
      queuedDates,
    });
    saveScrapeStateAtomic(resolvedPaths.statePath, state);
    return { db: nextDb, dbMutated: true, succeeded: true, auditDelta: verification.diff.counts };
  }

  let resumeState = buildResumableUnitState(state, unitPrefix, soc, state.cumulativeSocieties?.[pcId]);
  let attemptResult = null;
  let scrapeError = null;
  let verification = null;

  for (let cleanPass = 0; cleanPass < 2; cleanPass++) {
    attemptResult = null;
    scrapeError = null;
    verification = null;
    try {
      attemptResult = await fetchPagesWithRetries({
        soc,
        startPage: resumeState.startPage,
        initialPagesMap: resumeState.pagesMap,
        initialChallanMap: resumeState.challanMap,
        initialTotalPages: resumeState.totalPages,
        maxRetries,
        retryBackoffMs,
        maxDetailPages,
        fetchPageFn: (s, pageNum) =>
          activeAdapter.scrapeCumulativeSocietyPage(s, pageNum, { runId, state, existingDb: currentDb, cfg }),
        onPageStaged: async ({ pageNumber, totalPages, challans, contentHash, pagesMap, retryCount, scrapedAt }) => {
          state.stagedPages[`mode2|${pcId}|p${pageNumber}`] = {
            runId,
            mode: modeUsed,
            pcId,
            dateIso: null,
            expectedQtyQtl: round2(soc.expectedTcHcQtl),
            expectedAcQtl: round2(soc.expectedAcQtl),
            pageNumber,
            totalPages,
            challans,
            contentHash,
            scrapedAt,
          };
          state.cumulativeSocieties[pcId] = {
            ...(state.cumulativeSocieties[pcId] || {}),
            pcId,
            societyName: soc.societyName,
            status: 'IN_PROGRESS',
            expectedQtyQtl: round2(soc.expectedTcHcQtl),
            expectedAcQtl: round2(soc.expectedAcQtl),
            totalPages,
            pagesCompleted: Object.keys(pagesMap).length,
            lastCheckpointPage: pageNumber,
            retryCount,
            lastError: null,
            pages: pagesMap,
          };
          state.activeCheckpoint = {
            status: 'running',
            runId,
            mode: modeUsed,
            scopeKey: `mode2|${pcId}`,
            currentDateIso: null,
            currentPcId: pcId,
            lastCompletedPage: pageNumber,
            updatedAt: scrapedAt,
          };
          saveScrapeStateAtomic(resolvedPaths.statePath, state);
        },
      });

      const extractedChallans = Array.from(attemptResult.challanMap.values());
      verification = verifySocietyCompleteness({
        expectedQtyQtl: soc.expectedTcHcQtl,
        prevExpectedQtyQtl,
        expectedAcQtl: soc.expectedAcQtl,
        extractedChallans,
        priorChallans: priorForPc,
        pages: attemptResult.pagesMap,
        totalPages: attemptResult.totalPages,
        paginationStoppedPrematurely: attemptResult.paginationStoppedPrematurely,
      });

      if (!verification.passed && resumeState.resumed) {
        clearStagedEntriesForUnit(state, unitPrefix);
        resumeState = { startPage: 1, pagesMap: {}, challanMap: new Map(), totalPages: 0, resumed: false };
        continue;
      }
      break;
    } catch (err) {
      const isResumeAdvanceShift =
        resumeState.resumed &&
        (err.isStagedShift || /Failed advancing .* \((?:last_page|button_disabled)\)/i.test(String(err?.message || '')));
      if (isResumeAdvanceShift) {
        clearStagedEntriesForUnit(state, unitPrefix);
        resumeState = { startPage: 1, pagesMap: {}, challanMap: new Map(), totalPages: 0, resumed: false };
        continue;
      }
      scrapeError = err;
      break;
    }
  }

  const nowIso = new Date().toISOString();
  if (scrapeError || !verification || !verification.passed) {
    const existingStaged = getStagedEntriesForUnit(state, unitPrefix);
    const lastStagedPage = existingStaged.length > 0 ? existingStaged[existingStaged.length - 1].pageNumber : 0;
    const prevCum = state.cumulativeSocieties?.[pcId] || {};
    const retryCount = scrapeError?.retryCount ?? attemptResult?.retryCount ?? prevCum.retryCount ?? 0;
    const errMsg =
      scrapeError?.message || `completeness_gate_failed:${(verification?.gateFailures || ['unknown']).join(',')}`;
    const missedAudit = { ...emptyAuditCounts(), missed: verification?.diff?.counts?.missed || 0 };
    const nextDb = persistFailedSocietyOutcome({
      currentDb,
      state,
      soc,
      runId,
      startedAt,
      finishedAt: nowIso,
      sourceUrl,
      errMsg,
      modeUsed,
      resolvedPaths,
      queuedDates,
      totalPages: prevCum.totalPages || 0,
      pagesCompleted: existingStaged.length,
      lastCheckpointPage: lastStagedPage,
      retryCount,
      updateCumulativeState: true,
      audit: missedAudit,
    });
    return { db: nextDb, dbMutated: true, succeeded: false, auditDelta: missedAudit };
  }

  const extractedChallans = Array.from(attemptResult.challanMap.values());
  const nextDb = commitVerifiedSocietySlice(
    currentDb,
    {
      pcId,
      societyName: soc.societyName,
      challans: extractedChallans,
      archived: verification.diff.archived,
      expectedTcHcQtl: soc.expectedTcHcQtl,
      expectedAcQtl: soc.expectedAcQtl,
      pagesScraped: attemptResult.totalPages,
      audit: verification.diff.counts,
      status: 'ok',
    },
    { runId, startedAt, finishedAt: nowIso, sourceUrl }
  );
  writeJsonAtomic(resolvedPaths.dbPath, nextDb);
  clearAllStagedEntriesForSociety(state, pcId);

  state.cumulativeSocieties[pcId] = {
    pcId,
    societyName: soc.societyName,
    status: 'COMPLETE',
    expectedQtyQtl: round2(soc.expectedTcHcQtl),
    expectedAcQtl: round2(soc.expectedAcQtl),
    extractedQtyQtl: verification.extractedQtyQtl,
    extractedAcQtl: verification.extractedAcQtl,
    reconciled: true,
    totalPages: attemptResult.totalPages,
    pagesCompleted: verification.pagesCompleted,
    lastCheckpointPage: attemptResult.totalPages,
    retryCount: attemptResult.retryCount,
    lastError: null,
    lastVerifiedAt: nowIso,
    pages: attemptResult.pagesMap,
  };
  projectSocietyDatesInState(state, nextDb, soc, {
    status: 'COMPLETE',
    modeUsed,
    totalPages: attemptResult.totalPages,
    pagesCompleted: verification.pagesCompleted,
    lastCheckpointPage: attemptResult.totalPages,
    retryCount: attemptResult.retryCount,
    finishedAt: nowIso,
    queuedDates,
  });
  saveScrapeStateAtomic(resolvedPaths.statePath, state);
  return { db: nextDb, dbMutated: true, succeeded: true, auditDelta: verification.diff.counts };
}

/**
 * Dependency-injectable incremental scraper engine supporting Mode 1 -> Mode 2 fallback,
 * atomic PID locking, per-page crash staging, 5-gate completeness verification, and Excel export.
 */
async function runIncrementalSocietyTransportScraper({
  adapter = null,
  paths = {},
  cliOptions = {},
  nowDate = new Date(),
  syncConfig = null,
} = {}) {
  const nowDateObj = nowDate instanceof Date ? nowDate : new Date(nowDate);
  const startedAt = nowDateObj.toISOString();
  const runId = `tr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const baseDir = paths.dbPath ? path.dirname(paths.dbPath) : OUTPUT_DIR;
  const resolvedPaths = {
    dbPath: paths.dbPath || path.join(baseDir, 'society_transport_db.json'),
    xlsxPath: paths.xlsxPath || path.join(baseDir, 'society_transport_report.xlsx'),
    statePath: paths.statePath || path.join(baseDir, 'transport_scrape_state.json'),
    configPath: paths.configPath || path.join(baseDir, 'transport_sync_config.json'),
    lockPath: paths.lockPath || path.join(baseDir, 'transport_scrape.lock'),
  };

  const preLockCfg = loadConfigReadOnly(resolvedPaths.configPath, syncConfig || {});
  const lock = acquireScrapeLock(resolvedPaths.lockPath, {
    runId,
    staleMinutes: preLockCfg.execution.lockStaleMinutes,
    nowMs: nowDateObj.getTime(),
  });
  if (!lock.acquired) {
    return {
      status: 'skipped_locked',
      modeUsed: null,
      fallbackReason: null,
      audit: emptyAuditCounts(),
      state: null,
      db: null,
      lock,
    };
  }

  let ownAdapter = null;
  try {
    const cfg = loadOrCreateSyncConfig(resolvedPaths.configPath, syncConfig || {});
    let currentDb = readJsonSafe(resolvedPaths.dbPath, null);
    let state = loadOrBootstrapScrapeState(resolvedPaths.statePath, currentDb);

    let scheduleDecision = null;
    if (cliOptions.scheduled && !cliOptions.ignoreSchedule) {
      scheduleDecision = evaluateScheduledWindow(cfg, state, nowDateObj, {
        isStartup: Boolean(cliOptions.isStartup),
        forceTransport: false,
      });
      if (!scheduleDecision.shouldRun) {
        const skippedAt = new Date().toISOString();
        state.runHistory = [
          ...(state.runHistory || []),
          {
            runId,
            startedAt,
            finishedAt: skippedAt,
            slotKey: scheduleDecision.slotKey || cliOptions.slotKey || null,
            mode: null,
            fallbackReason: scheduleDecision.reason || 'outside_window',
            status: 'skipped_outside_schedule',
            queuedDates: [],
            societiesScraped: 0,
            societiesSkipped: 0,
            societiesFailed: 0,
            audit: emptyAuditCounts(),
          },
        ].slice(-50);
        saveScrapeStateAtomic(resolvedPaths.statePath, state);
        return {
          status: 'skipped_outside_schedule',
          decision: scheduleDecision,
          modeUsed: null,
          fallbackReason: null,
          audit: emptyAuditCounts(),
          state,
          db: currentDb,
        };
      }
    }

    const urls = loadUrls();
    const activeAdapter =
      adapter ||
      (ownAdapter = createPlaywrightAdapter(urls, {
        headless: Boolean(cliOptions.headless),
        maxDetailPages: Number(cfg.execution.maxDetailPages) || MAX_DETAIL_PAGES,
      }));

    const sourceUrl = urls.CENTER_TYPE_PROC_URL;
    const maxRetries = Math.max(1, Number(cfg.execution.maxRetriesPerTask) || 3);
    const retryBackoffMs = Array.isArray(cfg.execution.retryBackoffMs)
      ? cfg.execution.retryBackoffMs
      : [1500, 4000, 8000];
    const maxDetailPages = Number(cfg.execution.maxDetailPages) || MAX_DETAIL_PAGES;

    // Step 1: Always fetch cumulative #RadioButton3 parent summary once per run
    const cumulativeSummary = await activeAdapter.fetchCumulativeParentSummary();
    const cumulativeByPc = new Map((cumulativeSummary || []).map((s) => [s.pcId, s]));

    // Step 2: Determine queued dates & execution mode
    const datePlan = selectTargetDates(cfg, state, currentDb, nowDateObj, {
      date: cliOptions.date || null,
      from: cliOptions.from || null,
      to: cliOptions.to || null,
      reverify: Boolean(cliOptions.reverify),
      full: Boolean(cliOptions.full),
    });
    const queuedDates = datePlan.queuedDates;

    const requestedMode = cliOptions.mode || cfg.execution.preferredMode || 'auto';
    let modeUsed =
      requestedMode === 'cumulative' || queuedDates.length === 0 ? 'mode2_cumulative' : 'mode1_date_filter';
    let fallbackReason = null;
    let runAudit = emptyAuditCounts();
    let societiesSkipped = 0;
    let dbMutated = false;
    let societyOutcomeMap = new Map();
    let mode1VerifiedDates = [];

    // Step 3: Probe & execute Mode 1 (दिनांकवार) when enabled and queuedDates exist
    if (requestedMode !== 'cumulative' && queuedDates.length > 0) {
      const m1Out = await runMode1DateQueue({
        activeAdapter,
        queuedDates,
        state,
        currentDb,
        cumulativeByPc,
        cumulativeSummary,
        cfg,
        runId,
        startedAt,
        sourceUrl,
        resolvedPaths,
      });
      currentDb = m1Out.db;
      dbMutated = dbMutated || m1Out.dbMutated;
      modeUsed = m1Out.modeUsed;
      fallbackReason = m1Out.fallbackReason;
      societyOutcomeMap = m1Out.societyOutcomeMap;
      mode1VerifiedDates = m1Out.mode1VerifiedDates;
    }

    // Step 4: Identify Mode 2 societies to scrape (fallback/cumulative, or Mode 1 societies whose cumulative totals diverged)
    const societiesToRunMode2 = [];
    for (const soc of cumulativeSummary || []) {
      if (modeUsed === 'mode1_date_filter') {
        const dbSoc = currentDb?.societies?.[soc.pcId];
        const diverged =
          !dbSoc ||
          !dbSoc.reconciled ||
          societyOutcomeMap.get(soc.pcId) === 'failed' ||
          round2(dbSoc.extractedQtyQtl) !== round2(soc.expectedTcHcQtl) ||
          round2(dbSoc.extractedAcQtl) !== round2(soc.expectedAcQtl);
        if (diverged) societiesToRunMode2.push(soc);
        else societiesSkipped += 1;
        continue;
      }

      if (shouldSkipMode2Society(soc, state, currentDb, cliOptions, cfg)) {
        societiesSkipped += 1;
      } else {
        societiesToRunMode2.push(soc);
      }
    }

    // Step 5: Execute Mode 2 society-by-society
    for (const soc of societiesToRunMode2) {
      const m2Out = await runMode2SingleSociety({
        activeAdapter,
        soc,
        state,
        currentDb,
        queuedDates,
        modeUsed,
        cfg,
        runId,
        startedAt,
        sourceUrl,
        resolvedPaths,
        maxRetries,
        retryBackoffMs,
        maxDetailPages,
      });
      currentDb = m2Out.db;
      dbMutated = dbMutated || m2Out.dbMutated;
      societyOutcomeMap.set(soc.pcId, m2Out.succeeded ? 'ok' : 'failed');
    }

    const finishedAt = new Date().toISOString();
    const societiesSucceeded = Array.from(societyOutcomeMap.values()).filter((v) => v === 'ok').length;
    const societiesFailed = Array.from(societyOutcomeMap.values()).filter((v) => v === 'failed').length;
    const totalScrapedOrFailed = societiesSucceeded + societiesFailed;

    const latestRunLog = Array.isArray(currentDb?.extractionLogs)
      ? [...currentDb.extractionLogs].reverse().find((l) => l && l.runId === runId)
      : null;
    if (latestRunLog?.audit) {
      runAudit = { ...latestRunLog.audit };
    }

    const societyValues = Object.values(currentDb?.societies || {});
    const allDbSocietiesComplete =
      societyValues.length > 0 &&
      societyValues.every((s) => s.reconciled === true && (s.status === 'ok' || s.status === 'skipped_zero_qty'));

    let finalStatus;
    if (totalScrapedOrFailed === 0 && !dbMutated) {
      finalStatus = 'skipped_up_to_date';
    } else if (societiesFailed === 0) {
      finalStatus = 'ok';
    } else if (societiesSucceeded > 0) {
      finalStatus = 'partial';
    } else {
      finalStatus = 'failed';
    }

    if (currentDb && dbMutated && finalStatus !== 'skipped_up_to_date') {
      const expectedReconciledAll = finalStatus === 'ok' && allDbSocietiesComplete;
      if (
        currentDb.metadata?.status !== finalStatus ||
        Boolean(currentDb.metadata?.reconciledAll) !== expectedReconciledAll
      ) {
        currentDb = {
          ...currentDb,
          metadata: {
            ...currentDb.metadata,
            status: finalStatus,
            reconciledAll: expectedReconciledAll,
          },
        };
        writeJsonAtomic(resolvedPaths.dbPath, currentDb);
      }
    }

    if (finalStatus !== 'skipped_up_to_date' || queuedDates.length > 0) {
      recomputeDateRollups(state, currentDb, {
        runId,
        modeUsed,
        finishedAt,
        targetDates: queuedDates,
        runMissedCount: runAudit.missed,
        cumulativeSummaryCount: (cumulativeSummary || []).length,
        mode1VerifiedDates,
      });
    }

    if (finalStatus === 'ok' && (cliOptions.full || datePlan.skippedDates.length === 0)) {
      state.lastFullReverifyAt = finishedAt;
    }

    state.activeCheckpoint = {
      status: 'idle',
      runId,
      mode: modeUsed,
      scopeKey: null,
      currentDateIso: null,
      currentPcId: null,
      lastCompletedPage: 0,
      updatedAt: finishedAt,
    };

    const resolvedSlotKey = scheduleDecision?.slotKey || cliOptions.slotKey || null;
    state.runHistory = [
      ...(state.runHistory || []),
      {
        runId,
        startedAt,
        finishedAt,
        slotKey: resolvedSlotKey,
        mode: modeUsed,
        fallbackReason,
        status: finalStatus,
        queuedDates,
        societiesScraped: societiesSucceeded,
        societiesSkipped,
        societiesFailed,
        audit: runAudit,
      },
    ].slice(-50);

    if (cliOptions.scheduled && resolvedSlotKey) {
      state = markSlotAttempted(state, resolvedSlotKey, {
        status: finalStatus,
        runId,
        finishedAt,
      });
    }

    saveScrapeStateAtomic(resolvedPaths.statePath, state);

    if (currentDb && (dbMutated || !fs.existsSync(resolvedPaths.xlsxPath))) {
      writeExcelWorkbook(currentDb, resolvedPaths.xlsxPath, state);
    }

    return {
      status: finalStatus,
      modeUsed,
      fallbackReason,
      audit: runAudit,
      state,
      db: currentDb,
    };
  } finally {
    if (ownAdapter) {
      await ownAdapter.close().catch(() => {});
    }
    releaseScrapeLock(resolvedPaths.lockPath, runId);
  }
}

function parseIssueSecondsLocal(issueNo) {
  const s = String(issueNo || '').trim();
  if (s.length < 9) return null;
  const tail = s.slice(-9);
  if (!/^\d{9}$/.test(tail)) return null;
  const hh = parseInt(tail.slice(0, 2), 10);
  const mm = parseInt(tail.slice(2, 4), 10);
  const ss = parseInt(tail.slice(4, 6), 10);
  if (hh > 23 || mm > 59 || ss > 59) return null;
  return hh * 3600 + mm * 60 + ss;
}

function countDayTripsForGroup(challans = []) {
  const byVeh = new Map();
  let untaggedCount = 0;
  for (const ch of challans) {
    const veh = String(ch.vehicleNo || '').replace(/\s+/g, '').toUpperCase();
    if (!veh) {
      untaggedCount += 1;
      continue;
    }
    if (!byVeh.has(veh)) byVeh.set(veh, []);
    byVeh.get(veh).push(ch);
  }

  let trips = untaggedCount;
  for (const list of byVeh.values()) {
    const sorted = [...list].sort((a, b) => {
      const ta = parseIssueSecondsLocal(a.issueNo);
      const tb = parseIssueSecondsLocal(b.issueNo);
      if (ta !== null && tb !== null && ta !== tb) return ta - tb;
      return String(a.challanNo || a.issueNo || '').localeCompare(String(b.challanNo || b.issueNo || ''));
    });

    let cur = null;
    for (const ch of sorted) {
      const qty = Number(ch.quantityQtl) || 0;
      const bags = Number(ch.bags) || 0;
      const gdnKey = getCanonicalGodown(ch).toLowerCase();
      const t = parseIssueSecondsLocal(ch.issueNo);
      const canMerge =
        cur &&
        cur.gdnKey === gdnKey &&
        (cur.endSec === null || t === null || Math.abs(t - cur.endSec) <= 7200) &&
        cur.qty + qty <= 350 &&
        cur.bags + bags <= 875;
      if (canMerge) {
        cur.qty = round2(cur.qty + qty);
        cur.bags += bags;
        if (t !== null) cur.endSec = t;
      } else {
        cur = { gdnKey, endSec: t, qty, bags };
        trips += 1;
      }
    }
  }
  return trips;
}

function buildSocietyDayWorkbookRows(db) {
  const groups = new Map();
  for (const ch of db?.challans || []) {
    const pcId = String(ch?.pcId || '').trim();
    const dateIso = String(ch?.transportDateIso || '').trim() || 'unknown';
    const key = `${pcId}|${dateIso}`;
    let grp = groups.get(key);
    if (!grp) {
      grp = {
        pcId,
        societyName: ch.societyName || db?.societies?.[pcId]?.name || pcId,
        dateIso,
        dateDisplay: ch.transportDateRaw || dateIso,
        challans: [],
        qtyQtl: 0,
        acQtl: 0,
        bags: 0,
        vehicles: new Set(),
        godowns: new Set(),
        transporters: new Set(),
      };
      groups.set(key, grp);
    }
    grp.challans.push(ch);
    grp.qtyQtl = round2(grp.qtyQtl + (Number(ch.quantityQtl) || 0));
    grp.acQtl = round2(grp.acQtl + (Number(ch.acceptedQtyQtl) || 0));
    grp.bags += Number(ch.bags) || 0;
    const veh = String(ch.vehicleNo || '').replace(/\s+/g, '').toUpperCase();
    if (veh) grp.vehicles.add(veh);
    const gdn = getCanonicalGodown(ch);
    if (gdn) grp.godowns.add(gdn);
    if (ch.transporterName) grp.transporters.add(ch.transporterName);
  }

  return Array.from(groups.values())
    .sort((a, b) => a.pcId.localeCompare(b.pcId) || b.dateIso.localeCompare(a.dateIso))
    .map((g) => {
      const pendingAcQtl = round2(Math.max(0, g.qtyQtl - g.acQtl));
      const acPercent = g.qtyQtl > 0 ? round2((g.acQtl / g.qtyQtl) * 100) : 0;
      return {
        'PC ID': g.pcId,
        Society: g.societyName,
        'Date (ISO)': g.dateIso,
        'Portal Date': g.dateDisplay,
        'Truck Trips': countDayTripsForGroup(g.challans),
        'Unique Trucks': g.vehicles.size,
        Challans: g.challans.length,
        'Dispatched (Qtl)': g.qtyQtl,
        Bags: g.bags,
        'AC Accepted (Qtl)': g.acQtl,
        'Pending AC (Qtl)': pendingAcQtl,
        'AC %': acPercent,
        'Godown(s)': Array.from(g.godowns).sort().join(', '),
        'Transporter(s)': Array.from(g.transporters).sort().join(', '),
      };
    });
}

function buildCompletenessWorkbookRows(db, scrapeState) {
  const rows = [];
  const dates = scrapeState?.dates || {};
  const sortedDates = Object.keys(dates).sort().reverse();

  for (const dateIso of sortedDates) {
    const dateEntry = dates[dateIso] || {};
    const socMap = dateEntry.societies || {};
    const socKeys = Object.keys(socMap).sort();
    if (socKeys.length === 0) {
      rows.push({
        'Date (ISO)': dateIso,
        'Date Status': dateEntry.status || '',
        'PC ID': 'ALL',
        Society: '',
        Status: dateEntry.status || '',
        'Source Mode': dateEntry.sourceMode || '',
        'Pages Done': 0,
        'Total Pages': 0,
        Retries: 0,
        'Expected Qty (Qtl)': 0,
        'Extracted Qty (Qtl)': 0,
        'Expected AC (Qtl)': 0,
        'Extracted AC (Qtl)': 0,
        Reconciled: dateEntry.status === 'COMPLETE' ? 'YES' : 'NO',
        'Pending AC Date': dateEntry.hasPendingAc ? 'YES' : 'NO',
        'Last Verified': dateEntry.lastVerifiedAt || '',
        Error: '',
      });
      continue;
    }

    for (const pcId of socKeys) {
      const s = socMap[pcId] || {};
      rows.push({
        'Date (ISO)': dateIso,
        'Date Status': dateEntry.status || '',
        'PC ID': s.pcId || pcId,
        Society: s.societyName || db?.societies?.[pcId]?.name || '',
        Status: s.status || dateEntry.status || '',
        'Source Mode': s.sourceMode || dateEntry.sourceMode || '',
        'Pages Done': s.pagesCompleted ?? 0,
        'Total Pages': s.totalPages ?? 0,
        Retries: s.retryCount ?? 0,
        'Expected Qty (Qtl)': s.expectedQtyQtl ?? 0,
        'Extracted Qty (Qtl)': s.extractedQtyQtl ?? 0,
        'Expected AC (Qtl)': s.expectedAcQtl ?? 0,
        'Extracted AC (Qtl)': s.extractedAcQtl ?? 0,
        Reconciled: s.reconciled ? 'YES' : 'NO',
        'Pending AC Date': dateEntry.hasPendingAc ? 'YES' : 'NO',
        'Last Verified': s.lastVerifiedAt || dateEntry.lastVerifiedAt || '',
        Error: s.lastError || '',
      });
    }
  }

  if (rows.length === 0 && scrapeState?.cumulativeSocieties) {
    for (const [pcId, s] of Object.entries(scrapeState.cumulativeSocieties)) {
      rows.push({
        'Date (ISO)': 'CUMULATIVE',
        'Date Status': s.status || '',
        'PC ID': pcId,
        Society: s.societyName || db?.societies?.[pcId]?.name || '',
        Status: s.status || '',
        'Source Mode': scrapeState.portalCapabilities?.mode1Supported ? 'mode1_date_filter' : 'mode2_cumulative',
        'Pages Done': s.pagesCompleted ?? 0,
        'Total Pages': s.totalPages ?? 0,
        Retries: s.retryCount ?? 0,
        'Expected Qty (Qtl)': s.expectedQtyQtl ?? 0,
        'Extracted Qty (Qtl)': s.extractedQtyQtl ?? 0,
        'Expected AC (Qtl)': s.expectedAcQtl ?? 0,
        'Extracted AC (Qtl)': s.extractedAcQtl ?? 0,
        Reconciled: s.reconciled ? 'YES' : 'NO',
        'Pending AC Date': '',
        'Last Verified': s.lastVerifiedAt || '',
        Error: s.lastError || '',
      });
    }
  }

  return rows;
}

/**
 * Generates the multi-sheet Excel backup workbook from the normalized DB and scrape state.
 */
function writeExcelWorkbook(db, filePath, scrapeState = null) {
  const wb = XLSX.utils.book_new();
  const meta = db?.metadata || {};
  const counts = meta.counts || {};

  const summaryRows = [
    ['Metric', 'Value'],
    ['Season', meta.season || ''],
    ['District', meta.district || ''],
    ['Source URL', meta.sourceUrl || ''],
    ['Selection', `${meta.centerType || ''} / ${meta.reportType || ''}`],
    ['Last Extracted At', meta.lastExtractedAt || ''],
    ['Run Status', meta.status || ''],
    ['Reconciled All', meta.reconciledAll ? 'YES' : 'NO'],
    ['Total Societies Tracked', counts.societies ?? Object.keys(db?.societies || {}).length],
    ['Total Transporters', counts.transporters ?? (db?.transporters || []).length],
    ['Total Challans', counts.challans ?? (db?.challans || []).length],
    ['Unique Vehicles', counts.vehicles ?? Object.keys(db?.truckMaster || {}).length],
    ['Unique Godowns', counts.godowns ?? 0],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'Summary');

  const socRows = Object.values(db?.societies || {}).map((s) => ({
    'PC ID': s.pcId,
    Society: s.name,
    'Portal TC/HC (Qtl)': s.parentExpectedQtyQtl,
    'Extracted TC/HC (Qtl)': s.extractedQtyQtl,
    'Diff (Qtl)': s.qtyDiffQtl,
    'Extracted AC (Qtl)': s.extractedAcQtl,
    Bags: s.extractedBags,
    Challans: s.challanCount,
    'Pages Scraped': s.pagesScraped,
    Reconciled: s.reconciled ? 'YES' : 'NO',
    Status: s.status,
    Error: s.error || '',
    'Last Extracted': s.lastExtractedAt || s.lastAttemptAt || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(socRows.length ? socRows : [{}]), 'Society_Wise');

  const trRows = (db?.transporters || []).map((t) => ({
    Transporter: t.name,
    Challans: t.challanCount,
    'Total Qty (Qtl)': t.totalQtyQtl,
    'Total AC Qty (Qtl)': t.totalAcQtl,
    'Total Bags': t.totalBags,
    'Vehicles Count': (t.vehicles || []).length,
    'Vehicles List': (t.vehicles || []).join(', '),
    'Societies Count': (t.societies || []).length,
    'Godowns Served': (t.godowns || []).join(', '),
    'First Date': t.firstDateIso || '',
    'Last Date': t.lastDateIso || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(trRows.length ? trRows : [{}]), 'Transporter_Wise');

  const tmRows = Object.values(db?.truckMaster || {})
    .sort((a, b) => (b.maxTripQtyQtl || 0) - (a.maxTripQtyQtl || 0) || (b.totalQtyQtl || 0) - (a.totalQtyQtl || 0))
    .map((t) => ({
      'Vehicle No': t.vehicleNo,
      'Capacity Class': t.capacityClass,
      'Max Challan Wt (Qtl)': t.maxChallanQtyQtl,
      'Max Challan Bags': t.maxChallanBags,
      'Max Trip Wt (Qtl)': t.maxTripQtyQtl,
      'Max Trip Bags': t.maxTripBags,
      'Avg Trip Wt (Qtl)': t.avgTripQtyQtl,
      Trips: t.tripCount,
      Challans: t.challanCount,
      'Days Active': t.daysActive,
      'Total Lifted (Qtl)': t.totalQtyQtl,
      'Total AC (Qtl)': t.totalAcQtl,
      'Total Bags': t.totalBags,
      Transporter: t.transporterName || '',
      Societies: (t.societies || []).join(', '),
      Godowns: (t.godowns || []).join(', '),
      'First Seen': t.firstSeenAt,
      'Last Seen': t.lastSeenAt,
      New: t.isNewInLastRun ? 'NEW' : '',
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tmRows.length ? tmRows : [{}]), 'Truck_Master');

  const dateRows = (db?.dailySummary || []).map((d) => ({
    'Date (ISO)': d.dateIso,
    'Portal Date': d.dateDisplay,
    Challans: d.challans,
    'Dispatched Qty (Qtl)': d.qtyQtl,
    'AC Accepted (Qtl)': d.acQtl,
    Bags: d.bags,
    'Active Societies': d.societyCount,
    'Unique Vehicles': d.vehicleCount,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dateRows.length ? dateRows : [{}]), 'Date_Wise');

  const sdwRows = buildSocietyDayWorkbookRows(db);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sdwRows.length ? sdwRows : [{}]), 'Society_Day_Wise');

  const chRows = (db?.challans || []).map((c) => ({
    'PC ID': c.pcId,
    Society: c.societyName,
    'परिवहन दिनांक (ISO)': c.transportDateIso || '',
    'परिवहन दिनांक': c.transportDateRaw,
    'परिवहनकर्ता का नाम': c.transporterName,
    'ट्रक चालान क्रमाँक': c.challanNo,
    'जारी क्रमाँक': c.issueNo,
    'गाडी क्रमाँक': c.vehicleNo,
    'ड्रईवर का नाम': c.driverName,
    'Godown Type': c.godownType,
    'जारी गोदाम': c.issuedGodown,
    'गोदाम (प्राप्त)': c.receivedGodown,
    वस्तु: c.commodity,
    'मात्रा (Qtl)': c.quantityQtl,
    बोरी: c.bags,
    'स्वीकृति पत्र नं.': c.acNoteNo,
    'स्वीकृत मात्रा (Qtl)': c.acceptedQtyQtl,
    'अस्वीकृत मात्रा (Qtl)': c.rejectedQtyQtl,
    'वेब्रिज': c.weighbridgeName,
    'भरी गाडी वज़न': c.loadedWeight,
    'ख़ाली गाडी वज़न': c.emptyWeight,
    'WHR मात्रा': c.whrQty,
    Page: c.sourceRef?.pageNumber || '',
    'First Seen': c.firstSeenAt,
    'Last Seen': c.lastSeenAt,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(chRows.length ? chRows : [{}]), 'All_Challans');

  const logs = db?.extractionLogs || [];
  const latestLog = logs[logs.length - 1];
  const logRows = (latestLog?.perSocietyResults || []).map((r) => ({
    RunId: latestLog.runId,
    FinishedAt: latestLog.finishedAt,
    PC_ID: r.pcId,
    Society: r.societyName,
    Status: r.status,
    Pages: r.pagesScraped,
    Challans: r.challanCount,
    ExpectedQtyQtl: r.expectedQtyQtl,
    ExtractedQtyQtl: r.extractedQtyQtl,
    Reconciled: r.reconciled ? 'YES' : 'NO',
    Error: r.error || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(logRows.length ? logRows : [{}]), 'Extraction_Logs');

  const compRows = buildCompletenessWorkbookRows(db, scrapeState);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(compRows.length ? compRows : [{}]), 'Completeness_Status');

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const baseNoExt = filePath.replace(/\.xlsx$/i, '');
  const tmpXlsx = `${baseNoExt}.${process.pid}.${crypto.randomUUID()}.tmp.xlsx`;
  try {
    XLSX.writeFile(wb, tmpXlsx);
    fs.renameSync(tmpXlsx, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpXlsx)) fs.unlinkSync(tmpXlsx);
    } catch (_) {
      // Ignore temp cleanup error
    }
    throw err;
  }
}

async function runSocietyTransportScraper(options = {}) {
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const cliOptions = options.cliOptions || parseScraperCliArgs(process.argv.slice(2));
  const result = await runIncrementalSocietyTransportScraper({
    paths: {
      dbPath: DB_JSON_PATH,
      xlsxPath: REPORT_XLSX_PATH,
      statePath: STATE_JSON_PATH,
      configPath: CONFIG_JSON_PATH,
      lockPath: LOCK_FILE_PATH,
    },
    cliOptions,
    ...options,
  });

  log('');
  log('========================================================');
  log('  SOCIETY TRANSPORTATION EXTRACTION COMPLETE');
  log(`  Status       : ${result.status}${result.db?.metadata ? ` (Reconciled: ${result.db.metadata.reconciledAll})` : ''}`);
  log(`  Mode         : ${result.modeUsed || 'N/A'}${result.fallbackReason ? ` (${result.fallbackReason})` : ''}`);
  log(`  Audit        : +${result.audit.extracted} new, ~${result.audit.updated} updated, =${result.audit.duplicate} dup, -${result.audit.archived} archived, !${result.audit.missed} missed`);
  if (result.db?.metadata?.counts) {
    log(`  Societies    : ${result.db.metadata.counts.societies}`);
    log(`  Challans     : ${result.db.metadata.counts.challans}`);
  }
  log(`  JSON DB      : ${DB_JSON_PATH}`);
  log(`  State File   : ${STATE_JSON_PATH}`);
  log(`  Excel Export : ${REPORT_XLSX_PATH}`);
  log('========================================================');

  if (result.status === 'failed') {
    process.exitCode = 1;
  }
  return result;
}

if (require.main === module) {
  runSocietyTransportScraper().catch((err) => {
    console.error('Society transport scraper failed:', err);
    process.exit(err?.exitCode === 42 ? 42 : 1);
  });
}

module.exports = {
  runSocietyTransportScraper,
  runIncrementalSocietyTransportScraper,
  detectAndRunMode1ForDate,
  openSocietyDrillthroughAndAdvance,
  recomputeDateRollups,
  parseScraperCliArgs,
  writeExcelWorkbook,
  createPlaywrightAdapter,
};
