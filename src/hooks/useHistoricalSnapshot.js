import { useEffect, useState } from 'react';
import { normalizeCategoryDateYmd } from '../utils/centerCategoryRegistry.js';

const BASE_PREFIX = (import.meta.env?.BASE_URL || '/').replace(/\/$/, '');

export function normalizeSnapshotProcurement(raw) {
  if (!Array.isArray(raw)) return null;
  const parseNum = (v) => parseFloat(String(v || '0').replace(/,/g, '')) || 0;
  return raw.map((row) => {
    if (!Array.isArray(row)) return row;
    return {
      center_code: String(row[0] || '').trim(),
      society_name: String(row[1] || '').trim(),
      total_quantity_qtl: parseNum(row[2]),
      packed_qtl: parseNum(row[3]),
      today_quantity_qtl: 0,
      transported_qtl: parseNum(row[6] || row[8]),
      ac_qtl: parseNum(row[9]),
      rejected_qtl: parseNum(row[12]),
      yesterday_quantity_qtl: 0,
      transported_farmers: parseInt(String(row[7] || '0').replace(/,/g, ''), 10) || 0,
      total_farmers: parseInt(String(row[7] || '0').replace(/,/g, ''), 10) || 0,
    };
  });
}

/**
 * Show the "As On:" date picker only when it can meaningfully change data:
 * either at least one active Godown<->Society conversion exists, or archived
 * historical snapshots exist for dates other than today.
 */
export function shouldShowAsOnPicker(centerRegistry, availableDates = [], todayYmd = normalizeCategoryDateYmd(new Date())) {
  const hasConversions = Boolean(
    centerRegistry?.transitions?.some((t) => t && t.status !== 'voided')
  );
  if (hasConversions) return true;
  return Array.isArray(availableDates) && availableDates.some((d) => d && d !== todayYmd);
}

export function useHistoricalSnapshot(asOnDate) {
  const todayYmd = normalizeCategoryDateYmd(new Date());
  const [availableDates, setAvailableDates] = useState([]);
  const [snapshotState, setSnapshotState] = useState(null);

  useEffect(() => {
    let active = true;
    fetch(`${BASE_PREFIX}/scraper/output/history/index.json?t=${Date.now()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && Array.isArray(json?.dates)) {
          setAvailableDates(json.dates);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const hasSnapshotForDate = Boolean(asOnDate && asOnDate !== todayYmd && availableDates.includes(asOnDate));

  useEffect(() => {
    if (!hasSnapshotForDate) return undefined;
    let active = true;
    fetch(`${BASE_PREFIX}/scraper/output/history/${asOnDate}.json?t=${Date.now()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active) {
          setSnapshotState({ date: asOnDate, data: json || null });
        }
      })
      .catch(() => {
        if (active) {
          setSnapshotState({ date: asOnDate, data: null });
        }
      });
    return () => { active = false; };
  }, [asOnDate, hasSnapshotForDate]);

  const snapshot = hasSnapshotForDate && snapshotState?.date === asOnDate ? snapshotState.data : null;
  const loading = Boolean(hasSnapshotForDate && snapshotState?.date !== asOnDate);

  return {
    todayYmd,
    availableDates,
    snapshot,
    loading,
    isHistoricalView: Boolean(hasSnapshotForDate && snapshot),
    snapshotProcData: snapshot?.procurement_live ? normalizeSnapshotProcurement(snapshot.procurement_live) : null,
    snapshotKmsReports: snapshot?.kms_reports || null,
  };
}
