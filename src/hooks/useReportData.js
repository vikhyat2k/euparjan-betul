// useReportData — load a single report from IndexedDB
// Subscribes to 'euparjan:data-updated' custom event so hooks
// automatically re-fetch whenever new data is ingested.

import { useState, useEffect, useCallback } from 'react';
import { getReportData, getAllReportMeta } from '../utils/dataIngestion.js';

/**
 * Hook to load a single report type from IndexedDB.
 * Returns { data, uploadedAt, filename, rowCount, loading, error, reload }
 */
export function useReportData(reportType) {
  const [state, setState] = useState({
    data: null,
    uploadedAt: null,
    filename: null,
    rowCount: 0,
    loading: true,
    error: null,
  });

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!reportType) {
      setState((s) => ({ ...s, loading: false }));
      return;
    }
    if (!silent) {
      setState((s) => (s.data !== null ? s : { ...s, loading: true, error: null }));
    }
    try {
      const record = await getReportData(reportType);
      setState((s) => {
        const nextData = record?.data || null;
        const nextUp = record?.uploadedAt || null;
        if (s.data === nextData && s.uploadedAt === nextUp && !s.loading && !s.error) {
          return s;
        }
        return {
          data: nextData,
          uploadedAt: nextUp,
          filename: record?.filename || null,
          rowCount: record?.rowCount || 0,
          loading: false,
          error: null,
        };
      });
    } catch (err) {
      setState((s) => ({
        ...s,
        loading: false,
        error: err.message,
      }));
    }
  }, [reportType]);

  useEffect(() => {
    load();
  }, [load]);

  // Only re-fetch when THIS reportType updates (prevents multi-MB IDB storms)
  useEffect(() => {
    const handler = (ev) => {
      const changed = ev?.detail?.reportType;
      if (!changed || changed === reportType) {
        load({ silent: true });
      }
    };
    window.addEventListener('euparjan:data-updated', handler);
    return () => window.removeEventListener('euparjan:data-updated', handler);
  }, [load, reportType]);

  return { ...state, reload: load };
}

/**
 * Hook to load metadata for ALL reports (for freshness indicators).
 */
export function useAllReportMeta() {
  const [meta, setMeta] = useState([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const all = await getAllReportMeta();
      setMeta(all);
    } catch {
      setMeta([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  // Re-fetch on any data update (triggers freshness grid refresh)
  useEffect(() => {
    window.addEventListener('euparjan:data-updated', reload);
    return () => window.removeEventListener('euparjan:data-updated', reload);
  }, [reload]);

  return { meta, loading, reload };
}
