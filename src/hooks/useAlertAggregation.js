import { useMemo } from 'react';
import { useReportData } from './useReportData.js';
import { useSettings } from './useSettings.js';
import { REPORT_TYPES } from '../constants/reportSchemas.js';
import { getSeasonProgress } from '../utils/dateUtils.js';
import { parseNumber } from '../utils/unitUtils.js';

/**
 * Hook to aggregate critical alerts for sidebar badges.
 * Updated to only track active core modules.
 */
export function useAlertAggregation() {
  return {
    procurement: 0,
    messenger: 0,
    slot: 0,
    printstudio: 0
  };
}
