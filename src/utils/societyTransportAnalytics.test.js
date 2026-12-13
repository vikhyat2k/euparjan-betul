import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractTransportDb,
  filterChallans,
  aggregateTransportViews,
  formatQuantityValue,
  getChallanGodown,
  buildTransportCsv,
} from './societyTransportAnalytics.js';

const SAMPLE_DB = {
  metadata: {
    season: 'KMS 2026-27',
    district: 'बैतूल (Betul)',
    lastExtractedAt: '2026-12-13T12:00:00.000Z',
    status: 'ok',
    reconciledAll: true,
  },
  societies: {
    '59431056': { pcId: '59431056', name: 'Ghodadongri', parentExpectedQtyQtl: 500, extractedQtyQtl: 500, reconciled: true, status: 'ok' },
    '59431060': { pcId: '59431060', name: 'Chopna 1', parentExpectedQtyQtl: 200, extractedQtyQtl: 200, reconciled: true, status: 'ok' },
  },
  transporters: [],
  challans: [
    {
      recordKey: '59431056|594310560001',
      pcId: '59431056',
      societyName: 'Ghodadongri',
      transporterName: 'SHRI JYOTI ROAD LINES',
      transportDateRaw: '3-Dec-2026',
      transportDateIso: '2026-12-03',
      issueNo: 'I235943105601',
      challanNo: '594310560001',
      driverName: 'LOKESH YADAV',
      vehicleNo: 'NL01AJ8860',
      receivedGodown: 'OM SHATISH WAREHOUSE',
      destination: 'OM SHATISH WAREHOUSE',
      issuedGodown: 'OM SHATISH WAREHOUSE',
      commodity: 'धान सादा',
      quantityQtl: 250,
      bags: 625,
      acNoteNo: '2026133100055',
      acceptedQtyQtl: 250.58,
      rejectedQtyQtl: 0,
    },
    {
      recordKey: '59431056|594310560002',
      pcId: '59431056',
      societyName: 'Ghodadongri',
      transporterName: '=HACK_TRANSPORTER',
      transportDateRaw: '11-Dec-2026',
      transportDateIso: '2026-12-11',
      issueNo: 'I235943105602',
      challanNo: '594310560002',
      driverName: 'RAMPAL',
      vehicleNo: 'MP05G5454',
      receivedGodown: '',
      destination: 'OM SHATISH WAREHOUSE',
      issuedGodown: 'OM SHATISH WAREHOUSE',
      commodity: 'धान सादा',
      quantityQtl: 250,
      bags: 625,
      acNoteNo: '',
      acceptedQtyQtl: 0,
      rejectedQtyQtl: 0,
    },
    {
      recordKey: '59431060|594310600001',
      pcId: '59431060',
      societyName: 'Chopna 1',
      transporterName: 'SHRI JYOTI ROAD LINES',
      transportDateRaw: '12-Dec-2026',
      transportDateIso: '2026-12-12',
      issueNo: 'I235943106001',
      challanNo: '594310600001',
      driverName: 'DEEPAK',
      vehicleNo: 'MP48H0618',
      receivedGodown: 'BALAJI AGRO',
      destination: 'BALAJI AGRO',
      issuedGodown: 'BALAJI AGRO',
      commodity: 'धान सादा',
      quantityQtl: 200,
      bags: 500,
      acNoteNo: '2026133100190',
      acceptedQtyQtl: 200,
      rejectedQtyQtl: 0,
    },
  ],
  dailySummary: [],
  extractionLogs: [],
};

test('extractTransportDb unwraps IndexedDB array wrapper and preserves normalized slices', () => {
  const db = extractTransportDb([SAMPLE_DB]);
  assert.equal(db.challans.length, 3);
  assert.equal(Object.keys(db.societies).length, 2);
});

test('filterChallans filters by search, pcId, transporter, godown, acStatus, and inclusive date range', () => {
  assert.equal(filterChallans(SAMPLE_DB.challans, { search: 'NL01AJ' }).length, 1);
  assert.equal(filterChallans(SAMPLE_DB.challans, { pcId: '59431060' }).length, 1);
  assert.equal(filterChallans(SAMPLE_DB.challans, { transporter: 'SHRI JYOTI ROAD LINES' }).length, 2);
  assert.equal(filterChallans(SAMPLE_DB.challans, { godown: 'BALAJI AGRO' }).length, 1);
  assert.equal(filterChallans(SAMPLE_DB.challans, { acStatus: 'pending' }).length, 1);
  assert.equal(filterChallans(SAMPLE_DB.challans, { acStatus: 'issued' }).length, 2);
  assert.equal(
    filterChallans(SAMPLE_DB.challans, { dateFrom: '2026-12-10', dateTo: '2026-12-12' }).length,
    2
  );
});

test('aggregateTransportViews computes KPIs, transporter, society, godown, and date aggregations accurately', () => {
  const agg = aggregateTransportViews(SAMPLE_DB.challans, SAMPLE_DB.societies);
  assert.equal(agg.kpis.totalChallans, 3);
  assert.equal(agg.kpis.totalQtyQtl, 700);
  assert.equal(agg.kpis.totalAcQtl, 450.58);
  assert.equal(agg.kpis.pendingAcQtyQtl, 250);
  assert.equal(agg.kpis.totalBags, 1750);
  assert.equal(agg.kpis.uniqueVehicles, 3);
  assert.equal(agg.kpis.uniqueTransporters, 2);
  assert.equal(agg.bySociety.length, 2);
  assert.equal(agg.byTransporter.length, 2);
  assert.equal(agg.byDate.length, 3);
  assert.equal(agg.byDate[0].dateIso, '2026-12-03');
  assert.equal(agg.byDate[0].truckTrips, 1);
  assert.equal(agg.byDate[0].vehicleCount, 1);
});

test('estimateTruckTrips merges split challans of one load into 1 trip and separates 2nd trips by time/location/350 Qtl load limit', () => {
  const splitSameTrip = [
    {
      pcId: '59431056',
      transportDateIso: '2026-12-12',
      vehicleNo: 'MP19HA5340',
      receivedGodown: 'OM SHATISH WAREHOUSE',
      issueNo: 'I235943105620261212114221933',
      challanNo: '594310560036',
      quantityQtl: 111.2,
      bags: 278,
      acceptedQtyQtl: 111.2,
    },
    {
      pcId: '59431056',
      transportDateIso: '2026-12-12',
      vehicleNo: 'MP19HA5340',
      receivedGodown: 'OM SHATISH WAREHOUSE',
      issueNo: 'I235943105620261212115014233',
      challanNo: '594310560037',
      quantityQtl: 190,
      bags: 475,
      acceptedQtyQtl: 190,
    },
    // Same vehicle returns 9 hours later for 2nd 300 Qtl load
    {
      pcId: '59431056',
      transportDateIso: '2026-12-12',
      vehicleNo: 'MP19HA5340',
      receivedGodown: 'OM SHATISH WAREHOUSE',
      issueNo: 'I235943105620261212205615730',
      challanNo: '594310560044',
      quantityQtl: 300,
      bags: 750,
      acceptedQtyQtl: 300,
    },
    // Different vehicle making 2 back-to-back trips >350 Qtl even if within 2 hours
    {
      pcId: '59431060',
      transportDateIso: '2026-12-12',
      vehicleNo: 'UP94T2424',
      receivedGodown: 'PURVI WAREHOUSE',
      issueNo: 'I235943106020261212090000100',
      challanNo: '594310600010',
      quantityQtl: 300,
      bags: 750,
      acceptedQtyQtl: 300,
    },
    {
      pcId: '59431060',
      transportDateIso: '2026-12-12',
      vehicleNo: 'UP94T2424',
      receivedGodown: 'PURVI WAREHOUSE',
      issueNo: 'I235943106020261212103000100',
      challanNo: '594310600011',
      quantityQtl: 300,
      bags: 750,
      acceptedQtyQtl: 300,
    },
  ];

  const agg = aggregateTransportViews(splitSameTrip, {});
  assert.equal(agg.byDate.length, 1);
  assert.equal(agg.byDate[0].vehicleCount, 2);
  assert.equal(agg.byDate[0].truckTrips, 4);
  assert.equal(agg.byDate[0].challans, 5);
});

test('formatQuantityValue converts Qtl to MT cleanly', () => {
  assert.equal(formatQuantityValue(250.5, 'MT'), 25.05);
  assert.equal(formatQuantityValue(250.5, 'Qtl'), 250.5);
});

test('buildTransportCsv includes UTF-8 BOM and neutralizes CSV formula injection', () => {
  const csv = buildTransportCsv(SAMPLE_DB.challans, 'MT');
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes("'=HACK_TRANSPORTER"));
  assert.ok(csv.includes('25.00'));
});

test('getChallanGodown uses issuedGodown when destination is generic agency label (MPWLC/SWC/CWC) and receivedGodown is empty', () => {
  assert.equal(
    getChallanGodown({ receivedGodown: '', destination: 'MPWLC', issuedGodown: '11 gupta logistics warehousing' }),
    '11 gupta logistics warehousing'
  );
  assert.equal(
    getChallanGodown({ receivedGodown: 'OM SHATISH WAREHOUSE', destination: 'MPWLC', issuedGodown: 'OTHER' }),
    'OM SHATISH WAREHOUSE'
  );
});
