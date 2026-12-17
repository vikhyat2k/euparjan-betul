import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCenterTypeProcRows, computeDashboardAnalytics } from './dashboardAnalytics.js';
import { filterChallans, aggregateTransportViews } from './societyTransportAnalytics.js';
import { computeGunnyAnalytics } from './gunnySheet.js';

const SPLIT_KMS = {
  reports: {
    center_type_godown: {
      rows: [
        ['', 'Betul', 'Shahpur 59431075', '10', '200.00', '200.00', '200.00', '200.00', '0'],
        ['', 'Betul', 'Shahpur 59431075', '10', '200.00', '200.00', '200.00', '200.00', '0'],
      ],
    },
    center_type_society: {
      rows: [
        ['', 'Betul', 'Shahpur 59431075', '5', '100.00', '100.00', '80.00', '80.00', '0'],
      ],
    },
  },
};

const TEST_REGISTRY = {
  schemaVersion: 1,
  centres: { '59431075': { pcId: '59431075', name: 'Shahpur', initialCategory: 'godown' } },
  transitions: [
    {
      id: 't1',
      pcId: '59431075',
      previousCategory: 'godown',
      newCategory: 'society',
      effectiveDate: '2026-12-16',
      recordedAt: '2026-12-16T08:00:00Z',
      status: 'active',
    },
  ],
};

test('parseCenterTypeProcRows deduplicates intra-table SSRS repeats and merges genuine G+S split without duplicates', () => {
  const map = parseCenterTypeProcRows(SPLIT_KMS);
  assert.equal(map.size, 1);
  const shahpur = map.get('59431075');
  assert.equal(shahpur.procQtl, 300);
  assert.equal(shahpur.tcHcQtl, 280);
  assert.equal(shahpur.farmers, 15);
  assert.equal(shahpur.isPortalSplit, true);
  assert.deepEqual(shahpur.portalCategoriesPresent, ['godown', 'society']);
  assert.equal(shahpur.byPortalType.godown.procQtl, 200);
  assert.equal(shahpur.byPortalType.society.procQtl, 100);
});

test('computeDashboardAnalytics respects referenceDate against centerRegistry without duplicating 59431075', () => {
  const dec13 = computeDashboardAnalytics({
    kmsReports: SPLIT_KMS,
    centerRegistry: TEST_REGISTRY,
    referenceDate: new Date(2026, 11, 13),
  });
  assert.equal(dec13.centers.filter((c) => c.pcId === '59431075').length, 1);
  assert.equal(dec13.centers.find((c) => c.pcId === '59431075').category, 'godown');

  const dec16 = computeDashboardAnalytics({
    kmsReports: SPLIT_KMS,
    centerRegistry: TEST_REGISTRY,
    referenceDate: new Date(2026, 11, 16),
  });
  assert.equal(dec16.centers.filter((c) => c.pcId === '59431075').length, 1);
  assert.equal(dec16.centers.find((c) => c.pcId === '59431075').category, 'society');
});

test('filterChallans and aggregateTransportViews use transportDateIso category at transaction date', () => {
  const challans = [
    {
      pcId: '59431075',
      challanNo: 'C1',
      transportDateIso: '2026-12-14',
      quantityQtl: 200,
      acceptedQtyQtl: 200,
      bags: 500,
      receivedGodown: 'G1',
      vehicleNo: 'MP48H1111',
    },
    {
      pcId: '59431075',
      challanNo: 'C2',
      transportDateIso: '2026-12-16',
      quantityQtl: 150,
      acceptedQtyQtl: 0,
      bags: 375,
      receivedGodown: '',
      vehicleNo: 'MP48H2222',
    },
  ];
  const socOnly = filterChallans(challans, { centerCategory: 'society' }, TEST_REGISTRY);
  assert.equal(socOnly.length, 1);
  assert.equal(socOnly[0].challanNo, 'C2');

  const gdnOnly = filterChallans(challans, { centerCategory: 'godown' }, TEST_REGISTRY);
  assert.equal(gdnOnly.length, 1);
  assert.equal(gdnOnly[0].challanNo, 'C1');

  const agg = aggregateTransportViews(challans, {}, {}, {}, TEST_REGISTRY);
  assert.equal(agg.categoryBreakdown.godown.challanCount, 1);
  assert.equal(agg.categoryBreakdown.society.challanCount, 1);
});

test('computeGunnyAnalytics uses dynamic registry category for effective asOnDate', () => {
  const res = computeGunnyAnalytics({
    sheetData: { rows: [{ pcId: '59431075', receivedBags: 1000, sheetProcQtl: 100 }] },
    centerRegistry: TEST_REGISTRY,
    asOnDate: '2026-12-16',
  });
  assert.equal(res.rows[0].category, 'society');
});

test('computeDashboardAnalytics reconciles seller farmers, tcHc-backed liftedMT, and excludes absent PROV placeholders', () => {
  const procData = [
    { center_code: '59431056', total_quantity_qtl: 1000, packed_qtl: 1000, total_farmers: 18 },
    { center_code: '59431069', total_quantity_qtl: 146, packed_qtl: 0, total_farmers: 0 },
  ];
  const kmsReports = {
    reports: {
      center_type_society: {
        rows: [
          ['', 'Betul', 'Satpura 59431056', '25', '1000.00', '1000.00', '950.00', '700.00', '0'],
        ],
      },
      center_type_godown: {
        rows: [
          ['', 'Betul', 'Multai 59431069', '6', '146.00', '0.00', '0.00', '0.00', '0'],
        ],
      },
      ready_to_transport: {
        rows: [
          ['59431056', '100.00', '100.00', '2500', '20', '0.00', '0.00', '0.00'],
          ['59431069', '14.60', '0.00', '0', '0', '0.00', '14.60', '0.00'],
        ],
      },
    },
  };
  const dash = computeDashboardAnalytics({ procData, kmsReports, unit: 'MT' });
  const c56 = dash.centers.find((c) => c.pcId === '59431056');
  const c69 = dash.centers.find((c) => c.pcId === '59431069');

  // Seller farmers must come from center_type (25 + 6 = 31), not r2t (20 + 0 = 20) or proc_live (18 + 0 = 18)
  assert.equal(c56.farmersBilled, 25);
  assert.equal(c69.farmersBilled, 6);
  assert.equal(dash.summary.farmersBilled, 31);

  // liftedMT must equal tcHcMT (95 MT) and r2tMT must equal totalR2tMT - tcHcMT (5 MT) to match Messenger
  assert.equal(c56.liftedMT, 95);
  assert.equal(c56.r2tMT, 5);
  assert.equal(dash.summary.liftedMT, dash.summary.tcHcMT);
  assert.equal(dash.summary.r2tMT, 5);

  // Absent provisional placeholders (PROV-02) must not inflate totalCenters when absent from live data
  assert.equal(dash.centers.some((c) => c.pcId.startsWith('PROV-')), false);
});
