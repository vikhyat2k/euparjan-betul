import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractTransportDb,
  filterChallans,
  aggregateTransportViews,
  detectMultiChallanAudit,
  formatQuantityValue,
  getChallanGodown,
  buildTransportCsv,
  normalizeVehicleNo,
  resolveCanonicalGodownKey,
  buildGodownDepositMetrics,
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
  assert.equal(agg.byDate[0].uniqueTrucks, 2);
  assert.equal(agg.byDate[0].truckTrips, 4);
  assert.equal(agg.byDate[0].repeatTripTrucks, 2);
  assert.equal(agg.byDate[0].multiTripExtraCount, 2);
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

test('detectMultiChallanAudit confirms same-vehicle splits (including mixed >=20 + <20 MT) and flags unmatched consecutive <20 MT pairs without merging', () => {
  const challans = [
    // Reference pair on MP48H4475 (both <20 MT)
    {
      recordKey: '59431060|594310600007',
      pcId: '59431060',
      societyName: 'Chopna 1',
      transportDateIso: '2026-12-05',
      transportDateRaw: '5-Dec-2026',
      vehicleNo: 'MP48H4475',
      challanNo: '594310600007',
      issueNo: 'I23594310602026125174149000',
      receivedGodown: 'PURVI WAREHOUSE',
      quantityQtl: 154.8,
      bags: 387,
    },
    {
      recordKey: '59431060|594310600008',
      pcId: '59431060',
      societyName: 'Chopna 1',
      transportDateIso: '2026-12-05',
      transportDateRaw: '5-Dec-2026',
      vehicleNo: 'MP48H4475',
      challanNo: '594310600008',
      issueNo: 'I23594310602026125174711000',
      receivedGodown: 'PURVI WAREHOUSE',
      quantityQtl: 110,
      bags: 275,
    },
    // False-positive consecutive pair across two DIFFERENT vehicles: 0040 (NL01AJ6670) & 0041 (MP48H5375)
    {
      recordKey: '59431056|594310560039',
      pcId: '59431056',
      societyName: 'Ghodadongri',
      transportDateIso: '2026-12-12',
      transportDateRaw: '12-Dec-2026',
      vehicleNo: 'NL01AJ6670',
      challanNo: '594310560039',
      issueNo: 'I235943105620261212174110000',
      receivedGodown: 'OM SHATISH WAREHOUSE',
      quantityQtl: 250,
      bags: 625,
    },
    {
      recordKey: '59431056|594310560040',
      pcId: '59431056',
      societyName: 'Ghodadongri',
      transportDateIso: '2026-12-12',
      transportDateRaw: '12-Dec-2026',
      vehicleNo: 'NL01AJ6670',
      challanNo: '594310560040',
      issueNo: 'I235943105620261212181604000',
      receivedGodown: 'OM SHATISH WAREHOUSE',
      quantityQtl: 70,
      bags: 175,
    },
    {
      recordKey: '59431056|594310560041',
      pcId: '59431056',
      societyName: 'Ghodadongri',
      transportDateIso: '2026-12-12',
      transportDateRaw: '12-Dec-2026',
      vehicleNo: 'MP48H5375',
      challanNo: '594310560041',
      issueNo: 'I235943105620261212184140000',
      receivedGodown: 'OM SHATISH WAREHOUSE',
      quantityQtl: 188.4,
      bags: 471,
    },
    {
      recordKey: '59431056|594310560042',
      pcId: '59431056',
      societyName: 'Ghodadongri',
      transportDateIso: '2026-12-12',
      transportDateRaw: '12-Dec-2026',
      vehicleNo: 'MP48H5375',
      challanNo: '594310560042',
      issueNo: 'I235943105620261212184813000',
      receivedGodown: 'OM SHATISH WAREHOUSE',
      quantityQtl: 80,
      bags: 200,
    },
    // Unresolved consecutive <20 MT pair with missing vehicleNo within 20 min
    {
      recordKey: '59431059|594310590015',
      pcId: '59431059',
      societyName: 'Ratamati',
      transportDateIso: '2026-12-13',
      transportDateRaw: '13-Dec-2026',
      vehicleNo: '',
      challanNo: '594310590015',
      issueNo: 'I235943105920261213100000000',
      receivedGodown: 'BALAJI AGRO SERVICES WAREHOUSE',
      quantityQtl: 120,
      bags: 300,
    },
    {
      recordKey: '59431059|594310590016',
      pcId: '59431059',
      societyName: 'Ratamati',
      transportDateIso: '2026-12-13',
      transportDateRaw: '13-Dec-2026',
      vehicleNo: '',
      challanNo: '594310590016',
      issueNo: 'I235943105920261213102000000',
      receivedGodown: 'BALAJI AGRO SERVICES WAREHOUSE',
      quantityQtl: 130,
      bags: 325,
    },
  ];

  const audit = detectMultiChallanAudit(challans);
  assert.equal(audit.confirmedClusters.length, 3);
  assert.equal(audit.confirmedClusters.some((c) => c.vehicleNo === 'MP48H4475' && c.totalQtyQtl === 264.8 && c.totalBags === 662 && c.meetsBenchmark), true);
  assert.equal(audit.confirmedClusters.some((c) => c.vehicleNo === 'NL01AJ6670' && c.totalQtyQtl === 320), true);
  assert.equal(audit.confirmedClusters.some((c) => c.vehicleNo === 'MP48H5375' && c.totalQtyQtl === 268.4), true);

  assert.equal(audit.resolvedCrossVehiclePairs.length, 1);
  assert.equal(audit.resolvedCrossVehiclePairs[0].challanA.challanNo, '594310560040');
  assert.equal(audit.resolvedCrossVehiclePairs[0].challanB.challanNo, '594310560041');

  assert.equal(audit.suspectedPairs.length, 1);
  assert.equal(audit.suspectedPairs[0].challanA.challanNo, '594310590015');
  assert.equal(audit.suspectedPairs[0].challanB.challanNo, '594310590016');
  assert.equal(audit.suspectedPairs[0].combinedQtyQtl, 250);
  assert.equal(audit.suspectedPairs[0].meetsBenchmark, true);

  // Confirmed truck count on Dec 12 must remain 2 trips (NOT merged 0040+0041)
  const agg = aggregateTransportViews(challans, {});
  const dec12 = agg.byDate.find((d) => d.dateIso === '2026-12-12');
  assert.equal(dec12.truckTrips, 2);
});

test('getChallanGodown prefers receivedGodown then canonical issuedGodown over free-text destination typos', () => {
  assert.equal(
    getChallanGodown({ receivedGodown: '', issuedGodown: 'BALAJI AGRO SERVICES WAREHOUSE', destination: 'RATAMATI GODADONGRI' }),
    'BALAJI AGRO SERVICES WAREHOUSE'
  );
  assert.equal(
    getChallanGodown({ receivedGodown: '', issuedGodown: '11 gupta logistics warehousing', destination: 'mpwlcguptalogistics' }),
    '11 gupta logistics warehousing'
  );
});

test('aggregateTransportViews builds byTruck with per-truck maxChallan/maxTrip weights and respects truck-specific capacity limits', () => {
  const challans = [
    // Two back-to-back 240 Qtl loads on a known 240 Qtl light truck within 90 min
    {
      recordKey: '59431060|1',
      pcId: '59431060',
      societyName: 'Chopna 1',
      transportDateIso: '2026-12-12',
      vehicleNo: 'MP48H0575',
      challanNo: '594310600001',
      issueNo: 'I235943106020261212100000000',
      issuedGodown: 'PURVI WAREHOUSE',
      quantityQtl: 240,
      bags: 600,
      acceptedQtyQtl: 240,
    },
    {
      recordKey: '59431060|2',
      pcId: '59431060',
      societyName: 'Chopna 1',
      transportDateIso: '2026-12-12',
      vehicleNo: 'MP48H0575',
      challanNo: '594310600002',
      issueNo: 'I235943106020261212113000000',
      issuedGodown: 'PURVI WAREHOUSE',
      quantityQtl: 240,
      bags: 600,
      acceptedQtyQtl: 240,
    },
  ];
  const persistedMaster = {
    MP48H0575: { maxChallanQtyQtl: 240, maxTripQtyQtl: 240, capacityClass: '<26 MT (Light / 24 MT)', isNewInLastRun: true },
  };
  const agg = aggregateTransportViews(challans, {}, { maxTripQtl: 500 }, persistedMaster);
  assert.equal(agg.byDate[0].truckTrips, 2);
  assert.equal(agg.byTruck.length, 1);
  assert.equal(agg.byTruck[0].maxChallanQtyQtl, 240);
  assert.equal(agg.byTruck[0].maxTripQtyQtl, 240);
  assert.equal(agg.byTruck[0].tripCount, 2);
  assert.equal(agg.byTruck[0].isNewInLastRun, true);
});

test('normalizeVehicleNo collapses spacing/case variations and enforces 240 Qtl light-truck ceiling without 275 Qtl floor', () => {
  assert.equal(normalizeVehicleNo(' mp48 h 0575 '), 'MP48H0575');

  const challans = [
    {
      recordKey: '59431060|10',
      pcId: '59431060',
      societyName: 'Chopna 1',
      transportDateIso: '2026-12-12',
      vehicleNo: 'mp48 h 0575',
      challanNo: '594310600010',
      issueNo: 'I235943106020261212100000000',
      issuedGodown: 'PURVI WAREHOUSE',
      quantityQtl: 140,
      bags: 350,
    },
    {
      recordKey: '59431060|11',
      pcId: '59431060',
      societyName: 'Chopna 1',
      transportDateIso: '2026-12-12',
      vehicleNo: 'MP48H0575',
      challanNo: '594310600011',
      issueNo: 'I235943106020261212103000000',
      issuedGodown: 'PURVI WAREHOUSE',
      quantityQtl: 140,
      bags: 350,
    },
    // Missing vehicleNo consecutive <20 MT split within 15m falls back into 1 cluster/truck
    {
      recordKey: '59431059|20',
      pcId: '59431059',
      societyName: 'Ratamati',
      transportDateIso: '2026-12-12',
      vehicleNo: '',
      challanNo: '594310590020',
      issueNo: 'I235943105920261212120000000',
      issuedGodown: 'BALAJI AGRO SERVICES WAREHOUSE',
      quantityQtl: 120,
      bags: 300,
    },
    {
      recordKey: '59431059|21',
      pcId: '59431059',
      societyName: 'Ratamati',
      transportDateIso: '2026-12-12',
      vehicleNo: '',
      challanNo: '594310590021',
      issueNo: 'I235943105920261212121500000',
      issuedGodown: 'BALAJI AGRO SERVICES WAREHOUSE',
      quantityQtl: 130,
      bags: 325,
    },
  ];
  const persistedMaster = {
    MP48H0575: { maxChallanQtyQtl: 240, maxTripQtyQtl: 240 },
  };

  // 240 * 1.10 = 264 Qtl < 280 Qtl => splits into 2 trips instead of merging under old 275 Qtl floor
  const agg = aggregateTransportViews(challans, {}, { maxTripQtl: 500 }, persistedMaster);
  assert.equal(agg.kpis.uniqueVehicles, 1);
  assert.equal(agg.byDate[0].uniqueTrucks, 2); // 1 normalized vehicle + 1 untagged cluster
  assert.equal(agg.byDate[0].vehicleCount, 2);
  assert.equal(agg.byDate[0].truckTrips, 3); // 2 trips for MP48H0575 + 1 clustered missing-plate load
  assert.equal(agg.byDate[0].repeatTripTrucks, 1);
  assert.deepEqual(agg.byDate[0].repeatTripVehicleList, [{ vehicleNo: 'MP48H0575', trips: 2 }]);
});

test('resolveCanonicalGodownKey unifies Hindi mapping names and English portal warehouse names', () => {
  assert.equal(resolveCanonicalGodownKey('ओम सतीश वेयरहाउस सिलपटी शाहपुर'), resolveCanonicalGodownKey('OM SHATISH WAREHOUSE'));
  assert.equal(resolveCanonicalGodownKey('पूर्वी वे०हा० शाहपुर'), resolveCanonicalGodownKey('PURVI WAREHOUSE'));
  assert.equal(resolveCanonicalGodownKey('गुप्ता लाजिस्टिक्स सिलपटी शाहपुर'), resolveCanonicalGodownKey('11 gupta logistics warehousing'));
  assert.equal(resolveCanonicalGodownKey('गुप्‍ता वेयरहाउस'), resolveCanonicalGodownKey('11 gupta logistics warehousing'));
  assert.equal(resolveCanonicalGodownKey('बालाजी एग्रो वे०हा० रातामाटी घोडाडोंगरी'), resolveCanonicalGodownKey('BALAJI AGRO SERVICES WAREHOUSE'));
});

test('buildGodownDepositMetrics aggregates acceptedQtyQtl per godown and per society-godown route', () => {
  const challans = [
    { pcId: '59431061', receivedGodown: '11 gupta logistics warehousing', quantityQtl: 300, acceptedQtyQtl: 300.5, acNoteNo: 'AC1', bags: 750 },
    { pcId: '59431076', issuedGodown: '11 gupta logistics warehousing', quantityQtl: 250, acceptedQtyQtl: 0, acNoteNo: '', bags: 625 },
    { pcId: '59431060', receivedGodown: 'PURVI WAREHOUSE', quantityQtl: 200, acceptedQtyQtl: 199.8, acNoteNo: 'AC2', bags: 500 },
  ];
  const metrics = buildGodownDepositMetrics(challans);
  assert.equal(metrics.totalAcceptedQtl, 500.3);
  assert.equal(metrics.totalTcHcQtl, 750);
  assert.equal(metrics.totalPendingAcQtl, 250);
  assert.equal(metrics.byGodown.length, 2);

  const guptaKey = resolveCanonicalGodownKey('गुप्ता लाजिस्टिक्स सिलपटी शाहपुर');
  const guptaRow = metrics.byGodownMap.get(guptaKey);
  assert.equal(guptaRow.tcHcQtl, 550);
  assert.equal(guptaRow.acceptedQtl, 300.5);
  assert.equal(guptaRow.pendingAcQtl, 250);
  assert.deepEqual(guptaRow.societies, ['59431061', '59431076']);

  const soc61Gupta = metrics.bySocietyGodown.get(`59431061|${guptaKey}`);
  assert.equal(soc61Gupta.acceptedQtl, 300.5);
  const soc76Gupta = metrics.bySocietyGodown.get(`59431076|${guptaKey}`);
  assert.equal(soc76Gupta.acceptedQtl, 0);
  assert.equal(soc76Gupta.pendingAcQtl, 250);
});
