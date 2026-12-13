import { getGunnyAlertLevel, ALERT_LEVEL } from '../constants/policyRules.js';
import { STAFF_DIRECTORY } from '../constants/staffDirectory.js';
import { CENTER_CATEGORIES } from '../constants/centerMapping.js';
import { resolveCenterCategoryAtDate } from './centerCategoryRegistry.js';
import { parseNumber } from './unitUtils.js';

export const GUNNY_SHEET_ID = '13LUAcB6CZ70by4MVZJEJU_gNKqtIZklMKGXQc7qp7oQ';
export const GUNNY_SHEET_CSV_URL = `https://docs.google.com/spreadsheets/d/${GUNNY_SHEET_ID}/export?format=csv&gid=0`;
export const BAGS_PER_BALE = 500;
export const bagsToBales = (bags) => (Number(bags) || 0) / BAGS_PER_BALE;
const CACHE_KEY = 'euparjan_gunny_sheet_cache_v1';

/**
 * Parse RFC-4180 CSV text into a 2D array of trimmed strings.
 */
export function parseCsvMatrix(csvText) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}

/**
 * Parse the Betul Bardana / Daily Portal Input Google Sheet CSV into structured records.
 */
export function parseGunnySheetCsv(csvText) {
  const matrix = parseCsvMatrix(csvText);
  let asOfDate = null;
  let headerIdx = -1;

  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    const r = matrix[i];
    const rowJoined = r.join(' ').toLowerCase();
    if (rowJoined.includes('data as-of date')) {
      const dateCell = r.find((c) => /\d{1,2}\/\d{1,2}\/\d{4}/.test(c));
      if (dateCell) asOfDate = dateCell;
    }
    if (
      r.some((c) => c.includes('Center Code') || c.includes('केंद्र कोड')) &&
      r.some((c) => c.includes('Gunny Received') || c.includes('प्राप्त बारदाना'))
    ) {
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) {
    return { asOfDate, rows: [] };
  }

  const headers = matrix[headerIdx];
  const findCol = (patterns) =>
    headers.findIndex((h) => patterns.some((p) => String(h || '').toLowerCase().includes(p)));

  const colCode = findCol(['center code', 'केंद्र कोड']);
  const colName = findCol(['center / society', 'उपार्जन केंद्र']);
  const colFarmers = findCol(['farmers', 'किसानो']);
  const colProcQtl = findCol(['total purchased qtl', 'कुल खरीदी']);
  const colPayable = findCol(['payable amount', 'देय राशि']);
  const colNetPayable = findCol(['net payable', 'शुद्ध देय राशि']);
  const colPaid = findCol(['paid amount', 'भुगतान राशि']);
  const colR2tQtl = findCol(['ready to transport qtl', 'परिवहन हेतु तैयार']);
  const colTransQtl = findCol(['total transported qtl', 'कुल परिवहन']);
  const colAcMt = findCol(['accepted mt', 'स्वीकृत मात्रा']);
  const colReceived = findCol(['gunny received bags', 'प्राप्त बारदाना']);
  const colIssued = findCol(['gunny issued bags', 'जारी बारदाना']);
  const colUsedTrans = findCol(['gunny used in transport', 'परिवहन में उपयोग बारदाना']);

  const rows = [];
  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const r = matrix[i];
    if (!r || r.length < 3) continue;
    const pcId = String(r[colCode] || '').trim();
    if (!pcId || pcId.toLowerCase().includes('total') || pcId.includes('कुल योग')) continue;
    if (!/^(5\d{7}|PROV-\d+)$/i.test(pcId)) continue;

    rows.push({
      pcId,
      centerName: String(r[colName] || CENTER_CATEGORIES[pcId]?.name || pcId).trim(),
      farmers: parseInt(String(r[colFarmers] || '0').replace(/,/g, ''), 10) || 0,
      sheetProcQtl: parseNumber(r[colProcQtl]) || 0,
      payableRs: colPayable !== -1 ? (parseNumber(r[colPayable]) || 0) : 0,
      netPayableRs: colNetPayable !== -1 ? (parseNumber(r[colNetPayable]) || 0) : 0,
      paidRs: colPaid !== -1 ? (parseNumber(r[colPaid]) || 0) : 0,
      sheetR2tQtl: parseNumber(r[colR2tQtl]) || 0,
      sheetTransQtl: parseNumber(r[colTransQtl]) || 0,
      sheetAcMt: parseNumber(r[colAcMt]) || 0,
      receivedBags: Math.round(parseNumber(r[colReceived]) || 0),
      issuedBags: Math.round(parseNumber(r[colIssued]) || 0),
      transportUsedBags: Math.round(parseNumber(r[colUsedTrans]) || 0),
    });
  }

  return { asOfDate, rows };
}

export function loadCachedGunnySheet() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function fetchLiveGunnySheet({ force = false } = {}) {
  const cached = loadCachedGunnySheet();
  if (!force && cached && Date.now() - (cached.fetchedAt || 0) < 60 * 1000 && cached.rows?.length > 0) {
    return cached;
  }

  const url = `${GUNNY_SHEET_CSV_URL}&t=${Date.now()}`;
  const res = await fetch(url);
  if (!res.ok) {
    if (cached) return cached;
    throw new Error(`Google Sheet fetch failed (${res.status})`);
  }
  const text = await res.text();
  if (text.trim().startsWith('<!DOCTYPE html') || text.includes('ServiceLogin')) {
    if (cached) return cached;
    throw new Error('Google Sheet is private — share as "Anyone with the link (Viewer)"');
  }
  const parsed = parseGunnySheetCsv(text);
  const payload = {
    ...parsed,
    fetchedAt: Date.now(),
  };
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota errors
  }
  return payload;
}

/**
 * Compute per-center & district Bardana (Gunny Bag) status.
 * Consumed Bags = Qty Procured (Qtl) * 2.5 bags/Qtl (40 kg per bag = 25 bags per MT).
 */
export function computeGunnyAnalytics({
  sheetData,
  procQtlByCenter = new Map(),
  elapsedDays = 1,
  centerRegistry = null,
  asOnDate = null,
}) {
  const sheetRows = sheetData?.rows || [];
  if (sheetRows.length === 0) {
    return {
      asOfDate: sheetData?.asOfDate || null,
      fetchedAt: sheetData?.fetchedAt || null,
      rows: [],
      byCenter: new Map(),
      totals: {
        receivedBags: 0,
        issuedBags: 0,
        consumedBags: 0,
        balanceBags: 0,
        receivedBales: 0,
        consumedBales: 0,
        balanceBales: 0,
        procuredQtl: 0,
        payableRs: 0,
        netPayableRs: 0,
        paidRs: 0,
        criticalCount: 0,
        warningCount: 0,
        okCount: 0,
        avgDailyBags: 0,
        avgDailyBales: 0,
        daysRemaining: null,
      },
    };
  }

  const staffLookup = new Map();
  STAFF_DIRECTORY.forEach((s) => staffLookup.set(String(s.pc_id).trim(), s));

  const safeElapsed = Math.max(1, Number(elapsedDays) || 1);
  const byCenter = new Map();

  const rows = sheetRows.map((row) => {
    const liveProcQtl = procQtlByCenter.get(row.pcId);
    const procuredQtl =
      liveProcQtl !== undefined && liveProcQtl > 0 ? liveProcQtl : row.sheetProcQtl;

    // 1 bag = 40 kg => 2.5 bags per Quintal (25 bags per MT)
    const consumedBags = Math.round(procuredQtl * 2.5);
    const receivedBags = row.receivedBags || 0;
    const balanceBags = receivedBags - consumedBags;
    const avgDailyBags = consumedBags > 0 ? consumedBags / safeElapsed : 0;

    let daysRemaining = null;
    if (avgDailyBags > 0) {
      daysRemaining = balanceBags <= 0 ? 0 : balanceBags / avgDailyBags;
    }

    let level = getGunnyAlertLevel(daysRemaining);
    if (balanceBags <= 0 && (consumedBags > 0 || receivedBags === 0)) {
      level = balanceBags < 0 ? ALERT_LEVEL.CRITICAL : (consumedBags > 0 ? ALERT_LEVEL.CRITICAL : ALERT_LEVEL.WARNING);
    }

    const staff = staffLookup.get(row.pcId) || null;
    const mapped = CENTER_CATEGORIES[row.pcId];
    const resolved = resolveCenterCategoryAtDate(row.pcId, asOnDate, centerRegistry, CENTER_CATEGORIES);

    const item = {
      ...row,
      centerName: (resolved.name !== row.pcId ? resolved.name : '') || mapped?.name || row.centerName,
      category: resolved.category || mapped?.category || 'society',
      staff,
      procuredQtl,
      consumedBags,
      balanceBags,
      avgDailyBags,
      receivedBales: bagsToBales(receivedBags),
      consumedBales: bagsToBales(consumedBags),
      balanceBales: bagsToBales(balanceBags),
      avgDailyBales: bagsToBales(avgDailyBags),
      daysRemaining,
      level,
    };
    byCenter.set(row.pcId, item);
    return item;
  });

  const ord = { critical: 0, warning: 1, ok: 2, info: 3 };
  rows.sort((a, b) => {
    if ((ord[a.level] ?? 9) !== (ord[b.level] ?? 9)) return (ord[a.level] ?? 9) - (ord[b.level] ?? 9);
    return (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999);
  });

  const totals = rows.reduce(
    (acc, r) => {
      acc.receivedBags += r.receivedBags;
      acc.issuedBags += r.issuedBags;
      acc.consumedBags += r.consumedBags;
      acc.balanceBags += r.balanceBags;
      acc.procuredQtl += r.procuredQtl;
      acc.payableRs += r.payableRs || 0;
      acc.netPayableRs += r.netPayableRs || 0;
      acc.paidRs += r.paidRs || 0;
      if (r.level === ALERT_LEVEL.CRITICAL) acc.criticalCount += 1;
      else if (r.level === ALERT_LEVEL.WARNING) acc.warningCount += 1;
      else acc.okCount += 1;
      return acc;
    },
    {
      receivedBags: 0,
      issuedBags: 0,
      consumedBags: 0,
      balanceBags: 0,
      procuredQtl: 0,
      payableRs: 0,
      netPayableRs: 0,
      paidRs: 0,
      criticalCount: 0,
      warningCount: 0,
      okCount: 0,
    }
  );

  totals.receivedBales = bagsToBales(totals.receivedBags);
  totals.consumedBales = bagsToBales(totals.consumedBags);
  totals.balanceBales = bagsToBales(totals.balanceBags);
  totals.avgDailyBags = totals.consumedBags > 0 ? totals.consumedBags / safeElapsed : 0;
  totals.avgDailyBales = bagsToBales(totals.avgDailyBags);
  totals.daysRemaining =
    totals.avgDailyBags > 0 ? Math.max(0, totals.balanceBags / totals.avgDailyBags) : null;

  return {
    asOfDate: sheetData?.asOfDate || null,
    fetchedAt: sheetData?.fetchedAt || null,
    rows,
    byCenter,
    totals,
  };
}

/**
 * Format a WhatsApp alert message for low-Bardana centers (Critical & Warning).
 */
export function buildGunnyWhatsAppAlert({ rows, asOfDate, totals, singleCenter = null }) {
  const dateStr = asOfDate || new Date().toLocaleDateString('en-IN');

  const fmtBales = (b) => Math.round(Number(b) || 0).toLocaleString('en-IN');

  if (singleCenter) {
    const daysTxt =
      singleCenter.daysRemaining !== null
        ? `${singleCenter.daysRemaining.toFixed(1)} दिन`
        : '—';
    return [
      `*⚠️ बारदाना स्टॉक अलर्ट (तत्काल ध्यान दें) ⚠️*`,
      `*केंद्र:* ${singleCenter.centerName} [${singleCenter.pcId}]`,
      `*दिनांक:* ${dateStr} | *इकाई:* गठान (1 गठान = 500 नग)`,
      ``,
      `📦 *समितियों को प्रदाय बारदाना:* ${fmtBales(singleCenter.receivedBales)} गठान (${singleCenter.receivedBags.toLocaleString('en-IN')} नग)`,
      `🌾 *कुल खरीदी:* ${singleCenter.procuredQtl.toLocaleString('en-IN', { maximumFractionDigits: 2 })} Qtl`,
      `🧮 *उपयोग बारदाना (खरीदी अनुसार):* ${fmtBales(singleCenter.consumedBales)} गठान (${singleCenter.consumedBags.toLocaleString('en-IN')} नग)`,
      `🔴 *शेष बारदाना:* ${fmtBales(singleCenter.balanceBales)} गठान (${singleCenter.balanceBags.toLocaleString('en-IN')} नग) • ${daysTxt}`,
      ``,
      `कृपया खरीदी निरंतर रखने हेतु तत्काल अतिरिक्त बारदाना (गठान) की मांग / व्यवस्था सुनिश्चित करें।`,
    ].join('\n');
  }

  const alertCenters = (rows || []).filter(
    (r) => r.level === ALERT_LEVEL.CRITICAL || r.level === ALERT_LEVEL.WARNING
  );
  const lines = [
    `*📦 जिला बैतूल — बारदाना (गठान / Bales) स्टॉक अलर्ट 📦*`,
    `*दिनांक:* ${dateStr} | *1 गठान = 500 नग* | *आधार:* खरीदी × 2.5 नग/Qtl`,
    `• कुल प्रदाय: *${fmtBales(totals?.receivedBales)}* गठान | उपयोग: *${fmtBales(totals?.consumedBales)}* गठान | शेष: *${fmtBales(totals?.balanceBales)}* गठान`,
    ``,
  ];

  if (alertCenters.length === 0) {
    lines.push(`✅ सभी केंद्रों में 4 दिन से अधिक का बारदाना स्टॉक उपलब्ध है।`);
  } else {
    lines.push(`*⚠️ कम बारदाना वाले केंद्र (${alertCenters.length}):*`);
    alertCenters.forEach((c, idx) => {
      const icon = c.level === ALERT_LEVEL.CRITICAL ? '🔴' : '🟠';
      const daysTxt = c.daysRemaining !== null ? `${c.daysRemaining.toFixed(1)} दिन` : '0 दिन';
      lines.push(
        `${idx + 1}. ${icon} *${c.centerName}* [${c.pcId}]\n   प्रदाय: ${fmtBales(c.receivedBales)} | उपयोग: ${fmtBales(c.consumedBales)} | *शेष: ${fmtBales(c.balanceBales)} गठान (${daysTxt})*`
      );
    });
    lines.push(``);
    lines.push(`कृपया संबंधित केंद्र प्रभारी एवं परिवहन शाखा तत्काल बारदाना आपूर्ति सुनिश्चित करें।`);
  }

  return lines.join('\n');
}
