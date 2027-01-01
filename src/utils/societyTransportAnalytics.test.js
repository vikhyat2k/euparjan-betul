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
  buildLastAcNoteGodownMap,
  resolveActiveMappedGodowns,
  resolveActiveSocietyGodownLabel,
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

test('getChallanGodown uses strictly receivedGodown (portal गोदाम column right of अस्वीकृत मात्रा) and returns empty when unreceived', () => {
  assert.equal(
    getChallanGodown({ receivedGodown: '', destination: 'MPWLC', issuedGodown: '11 gupta logistics warehousing' }),
    ''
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

test('getChallanGodown ignores free-text destination typos and issuedGodown when receivedGodown is absent', () => {
  assert.equal(
    getChallanGodown({ receivedGodown: '', issuedGodown: 'BALAJI AGRO SERVICES WAREHOUSE', destination: 'RATAMATI GODADONGRI' }),
    ''
  );
  assert.equal(
    getChallanGodown({ receivedGodown: 'BALAJI AGRO SERVICES WAREHOUSE', issuedGodown: 'OTHER', destination: 'RATAMATI GODADONGRI' }),
    'BALAJI AGRO SERVICES WAREHOUSE'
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
  assert.equal(resolveCanonicalGodownKey('सांई वेयरहाउस पूंजी'), 'sai_punji');
  assert.equal(resolveCanonicalGodownKey('05 saiwarehouse sewa sahakari samiti chopna - 233100401007'), 'sai_punji');
  assert.equal(resolveCanonicalGodownKey('श्री दादाजी साई वेयरहाउस पाढर 17'), 'dadaji');
  assert.equal(resolveCanonicalGodownKey('SHRI DADAJI SAI WAREHOUSE PADHAR 2'), 'dadaji');
  assert.equal(resolveCanonicalGodownKey('12 SHRI DADA JI SAI WAREHOUSE PAADHR'), 'dadaji');
});

test('buildGodownDepositMetrics aggregates acceptedQtyQtl strictly by receivedGodown and separates unreceived challans', () => {
  const challans = [
    { pcId: '59431061', receivedGodown: '11 gupta logistics warehousing', quantityQtl: 300, acceptedQtyQtl: 300.5, acNoteNo: 'AC1', bags: 750 },
    { pcId: '59431076', receivedGodown: '', issuedGodown: '11 gupta logistics warehousing', quantityQtl: 250, acceptedQtyQtl: 0, acNoteNo: '', bags: 625 },
    { pcId: '59431060', receivedGodown: 'PURVI WAREHOUSE', quantityQtl: 200, acceptedQtyQtl: 199.8, acNoteNo: 'AC2', bags: 500 },
  ];
  const metrics = buildGodownDepositMetrics(challans);
  assert.equal(metrics.totalAcceptedQtl, 500.3);
  assert.equal(metrics.totalTcHcQtl, 750);
  assert.equal(metrics.totalPendingAcQtl, 250);
  assert.equal(metrics.unreceivedChallans, 1);
  assert.equal(metrics.unreceivedQtl, 250);
  assert.equal(metrics.byGodown.length, 2);

  const guptaKey = resolveCanonicalGodownKey('गुप्ता लाजिस्टिक्स सिलपटी शाहपुर');
  const guptaRow = metrics.byGodownMap.get(guptaKey);
  assert.equal(guptaRow.tcHcQtl, 300);
  assert.equal(guptaRow.acceptedQtl, 300.5);
  assert.equal(guptaRow.pendingAcQtl, 0);
  assert.deepEqual(guptaRow.societies, ['59431061']);

  const soc61Gupta = metrics.bySocietyGodown.get(`59431061|${guptaKey}`);
  assert.equal(soc61Gupta.acceptedQtl, 300.5);
  assert.equal(metrics.bySocietyGodown.get(`59431076|${guptaKey}`), undefined);
});

test('extractTransportScrapeState and extractTransportSyncConfig unwrap IndexedDB array wrappers safely', async () => {
  const { extractTransportScrapeState, extractTransportSyncConfig } = await import('./societyTransportAnalytics.js');
  const stateObj = { schemaVersion: 1, dates: { '2026-12-13': { status: 'COMPLETE' } }, runHistory: [] };
  const cfgObj = { schemaVersion: 1, enabled: true, schedule: { timezone: 'Asia/Kolkata' } };

  assert.deepEqual(extractTransportScrapeState([stateObj]), stateObj);
  assert.deepEqual(extractTransportScrapeState(stateObj), stateObj);
  assert.equal(extractTransportScrapeState([]), null);
  assert.equal(extractTransportScrapeState(null), null);

  assert.deepEqual(extractTransportSyncConfig([cfgObj]), cfgObj);
  assert.deepEqual(extractTransportSyncConfig(cfgObj), cfgObj);
  assert.equal(extractTransportSyncConfig([]), null);
  assert.equal(extractTransportSyncConfig(undefined), null);
});

test('buildSocietyDaySummary computes clusterDayChallans metrics, society_first/date_first groups & subtotals, and grandTotal', async () => {
  const { buildSocietyDaySummary } = await import('./societyTransportAnalytics.js');
  const challans = [
    // 59431056 on 2026-12-12: MP19HA5340 split trip (2 challans -> 1 trip) + 2nd trip 9h later (1 challan -> 1 trip) => 2 trips, 1 unique, 1 repeat
    {
      recordKey: '59431056|36',
      pcId: '59431056',
      societyName: 'Ghodadongri',
      transportDateIso: '2026-12-12',
      transportDateRaw: '12-Dec-2026',
      vehicleNo: 'MP19HA5340',
      receivedGodown: 'OM SHATISH WAREHOUSE',
      issueNo: 'I235943105620261212114221933',
      challanNo: '594310560036',
      quantityQtl: 111.2,
      bags: 278,
      acNoteNo: 'AC1',
      acceptedQtyQtl: 111.2,
    },
    {
      recordKey: '59431056|37',
      pcId: '59431056',
      societyName: 'Ghodadongri',
      transportDateIso: '2026-12-12',
      transportDateRaw: '12-Dec-2026',
      vehicleNo: 'MP19HA5340',
      receivedGodown: 'OM SHATISH WAREHOUSE',
      issueNo: 'I235943105620261212115014233',
      challanNo: '594310560037',
      quantityQtl: 190,
      bags: 475,
      acNoteNo: 'AC2',
      acceptedQtyQtl: 190,
    },
    {
      recordKey: '59431056|44',
      pcId: '59431056',
      societyName: 'Ghodadongri',
      transportDateIso: '2026-12-12',
      transportDateRaw: '12-Dec-2026',
      vehicleNo: 'MP19HA5340',
      receivedGodown: 'PURVI WAREHOUSE',
      issueNo: 'I235943105620261212205615730',
      challanNo: '594310560044',
      quantityQtl: 300,
      bags: 750,
      acNoteNo: '',
      acceptedQtyQtl: 0,
    },
    // 59431056 on 2026-12-03: 1 challan, 1 trip
    SAMPLE_DB.challans[0],
    // 59431060 on 2026-12-12: 1 challan, 1 trip
    SAMPLE_DB.challans[2],
  ];

  // society_first: sorted pcId asc (59431056, 59431060), dateIso desc (2026-12-12 before 2026-12-03)
  const socFirst = buildSocietyDaySummary({
    challans,
    societies: SAMPLE_DB.societies,
    groupingMode: 'society_first',
  });
  assert.equal(socFirst.zeroDispatchSuppressed, false);
  assert.equal(socFirst.rows.length, 3);
  assert.deepEqual(
    socFirst.rows.map((r) => `${r.pcId}|${r.dateIso}`),
    ['59431056|2026-12-12', '59431056|2026-12-03', '59431060|2026-12-12']
  );

  const row56Dec12 = socFirst.rows[0];
  assert.equal(row56Dec12.challans, 3);
  assert.equal(row56Dec12.truckTrips, 2);
  assert.equal(row56Dec12.uniqueTrucks, 1);
  assert.equal(row56Dec12.repeatTripTrucks, 1);
  assert.deepEqual(row56Dec12.repeatTripVehicleList, [{ vehicleNo: 'MP19HA5340', trips: 2 }]);
  assert.equal(row56Dec12.qtyQtl, 601.2);
  assert.equal(row56Dec12.bags, 1503);
  assert.equal(row56Dec12.acQtl, 301.2);
  assert.equal(row56Dec12.pendingAcQtyQtl, 300);
  assert.equal(row56Dec12.acPercent, 50.1);
  assert.deepEqual(row56Dec12.godowns, ['OM SHATISH WAREHOUSE', 'PURVI WAREHOUSE']);
  assert.equal(row56Dec12.isZeroDispatch, false);

  assert.equal(socFirst.groups.length, 2);
  assert.equal(socFirst.groups[0].pcId, '59431056');
  assert.equal(socFirst.groups[0].rows.length, 2);
  assert.equal(socFirst.groups[0].challans, 4);
  assert.equal(socFirst.groups[0].truckTrips, 3);
  assert.equal(socFirst.groups[0].uniqueTrucks, 2);
  assert.equal(socFirst.groups[0].qtyQtl, 851.2);
  assert.equal(socFirst.groups[0].acQtl, 551.78);
  assert.equal(socFirst.groups[0].pendingAcQtyQtl, 300);

  // date_first: sorted dateIso desc (2026-12-12, 2026-12-03), pcId asc
  const dateFirst = buildSocietyDaySummary({
    challans,
    societies: SAMPLE_DB.societies,
    groupingMode: 'date_first',
  });
  assert.deepEqual(
    dateFirst.rows.map((r) => `${r.dateIso}|${r.pcId}`),
    ['2026-12-12|59431056', '2026-12-12|59431060', '2026-12-03|59431056']
  );
  assert.equal(dateFirst.groups.length, 2);
  assert.equal(dateFirst.groups[0].dateIso, '2026-12-12');
  assert.equal(dateFirst.groups[0].rows.length, 2);
  assert.equal(dateFirst.groups[0].challans, 4);
  assert.equal(dateFirst.groups[0].truckTrips, 3);
  assert.equal(dateFirst.groups[0].uniqueTrucks, 2);
  assert.equal(dateFirst.groups[0].qtyQtl, 801.2);

  assert.equal(dateFirst.grandTotal.challans, 5);
  assert.equal(dateFirst.grandTotal.truckTrips, 4);
  assert.equal(dateFirst.grandTotal.uniqueTrucks, 3);
  assert.equal(dateFirst.grandTotal.qtyQtl, 1051.2);
  assert.equal(dateFirst.grandTotal.bags, 2628);
  assert.equal(dateFirst.grandTotal.acQtl, 751.78);
  assert.equal(dateFirst.grandTotal.pendingAcQtyQtl, 300);
  assert.equal(dateFirst.grandTotal.acPercent, 71.52);
});

test('buildSocietyDaySummary emits dynamic 0-dispatch category dates and suppresses 0-rows under attribute filters', async () => {
  const { buildSocietyDaySummary } = await import('./societyTransportAnalytics.js');
  const registry = {
    schemaVersion: 1,
    centres: {
      '59431060': { pcId: '59431060', initialCategory: 'godown' },
    },
    transitions: [
      { id: 't1', pcId: '59431060', newCategory: 'society', effectiveDate: '2026-12-05', status: 'active' },
    ],
  };
  const dailySummary = [
    { dateIso: '2026-12-03', dateDisplay: '03-Dec-2026' },
    { dateIso: '2026-12-05', dateDisplay: '05-Dec-2026' },
  ];

  // Filter centerCategory='society' with includeZeroDispatch=true -> 59431060 appears on 2026-12-05 (0-dispatch) but NOT on 2026-12-03 (when it was godown)
  const padded = buildSocietyDaySummary({
    challans: SAMPLE_DB.challans,
    societies: SAMPLE_DB.societies,
    dailySummary,
    centerRegistry: registry,
    filters: { centerCategory: 'society', dateFrom: '2026-12-03', dateTo: '2026-12-05' },
    groupingMode: 'society_first',
    includeZeroDispatch: true,
  });
  assert.equal(padded.zeroDispatchSuppressed, false);
  const s60Rows = padded.rows.filter((r) => r.pcId === '59431060');
  assert.equal(s60Rows.some((r) => r.dateIso === '2026-12-03'), false);
  assert.equal(s60Rows.some((r) => r.dateIso === '2026-12-05' && r.isZeroDispatch === true), true);

  // When godown, transporter, or acStatus='issued' filter is set, 0-dispatch rows are suppressed cleanly
  for (const attrFilter of [
    { godown: 'OM SHATISH' },
    { transporter: 'SHRI JYOTI ROAD LINES' },
    { acStatus: 'issued' },
  ]) {
    const suppressed = buildSocietyDaySummary({
      challans: [],
      societies: SAMPLE_DB.societies,
      dailySummary,
      filters: attrFilter,
      includeZeroDispatch: true,
    });
    assert.equal(suppressed.zeroDispatchSuppressed, true);
    assert.equal(suppressed.rows.length, 0);
  }

  // acStatus='pending', search, and pcId do NOT suppress 0-dispatch and narrow candidate societies properly
  const pendingFiltered = buildSocietyDaySummary({
    challans: SAMPLE_DB.challans,
    societies: SAMPLE_DB.societies,
    dailySummary,
    filters: { search: 'Chopna', acStatus: 'pending', dateFrom: '2026-12-03', dateTo: '2026-12-05' },
    includeZeroDispatch: true,
  });
  assert.equal(pendingFiltered.zeroDispatchSuppressed, false);
  assert.equal(pendingFiltered.rows.length, 2);
  assert.ok(pendingFiltered.rows.every((r) => r.pcId === '59431060' && r.isZeroDispatch === true));
});

test('REPORT_TYPES and REPORT_SCHEMAS register TRANSPORT_SCRAPE_STATE and TRANSPORT_SYNC_CONFIG as internalOnly', async () => {
  const { REPORT_TYPES, getSchema } = await import('../constants/reportSchemas.js');
  assert.equal(REPORT_TYPES.TRANSPORT_SCRAPE_STATE, 'transport_scrape_state');
  assert.equal(REPORT_TYPES.TRANSPORT_SYNC_CONFIG, 'transport_sync_config');
  assert.equal(getSchema(REPORT_TYPES.TRANSPORT_SCRAPE_STATE)?.internalOnly, true);
  assert.equal(getSchema(REPORT_TYPES.TRANSPORT_SYNC_CONFIG)?.internalOnly, true);
});

test('buildTruckMasterView exposes associated challanNumbers and transportation dates per deduplicated unique truck', async () => {
  const { buildTruckMasterView } = await import('./societyTransportAnalytics.js');
  const challans = [
    { recordKey: '59431056|C1', pcId: '59431056', challanNo: '594310560001', transportDateIso: '2026-12-03', transportDateRaw: '3-Dec-2026', vehicleNo: 'mp48 h 0575', quantityQtl: 120, bags: 300, acceptedQtyQtl: 120, receivedGodown: 'G1' },
    { recordKey: '59431056|C2', pcId: '59431056', challanNo: '594310560002', transportDateIso: '2026-12-03', transportDateRaw: '3-Dec-2026', vehicleNo: 'MP48H0575', quantityQtl: 100, bags: 250, acceptedQtyQtl: 100, receivedGodown: 'G1' },
    { recordKey: '59431060|C3', pcId: '59431060', challanNo: '594310600003', transportDateIso: '2026-12-05', transportDateRaw: '5-Dec-2026', vehicleNo: 'MP48H0575', quantityQtl: 200, bags: 500, acceptedQtyQtl: 0, receivedGodown: '' },
  ];
  const rows = buildTruckMasterView(challans, {}, {});
  assert.equal(rows.length, 1);
  assert.equal(rows[0].vehicleNo, 'MP48H0575');
  assert.deepEqual(rows[0].challanNumbers, ['594310560001', '594310560002', '594310600003']);
  assert.deepEqual(rows[0].dates, ['2026-12-03', '2026-12-05']);
  assert.equal(rows[0].totalBags, 1050);
  assert.equal(rows[0].totalQtyQtl, 420);
});

test('resolveCanonicalGodownKey maps 08 SWC OWN GODOWN to swanirmit', () => {
  assert.equal(resolveCanonicalGodownKey('08 SWC OWN GODOWN'), 'swanirmit');
  assert.equal(resolveCanonicalGodownKey('स्वनिर्मित गोदाम बैतूल'), 'swanirmit');
});

test('buildLastAcNoteGodownMap and resolveActiveMappedGodowns pick only the latest AC note godown', () => {
  const challans = [
    { pcId: '59431056', transportDateIso: '2026-12-10', acNoteNo: '2026133100100', receivedGodown: 'OM SHATISH WAREHOUSE', issuedGodown: 'OM SHATISH WAREHOUSE' },
    { pcId: '59431056', transportDateIso: '2026-12-25', acNoteNo: '2026133100627', receivedGodown: '08 SWC OWN GODOWN', issuedGodown: '08 SWC OWN GODOWN' },
    // Newer challan on 26 Dec with NO AC note must be ignored
    { pcId: '59431076', transportDateIso: '2026-12-24', acNoteNo: '2026133100596', receivedGodown: 'OM SHATISH WAREHOUSE', issuedGodown: 'OM SHATISH WAREHOUSE' },
    { pcId: '59431076', transportDateIso: '2026-12-26', acNoteNo: '', receivedGodown: '', issuedGodown: 'VINAYKAM WAREHOUSE' },
  ];

  const map = buildLastAcNoteGodownMap(challans);
  assert.equal(map.get('59431056')?.godownKey, 'swanirmit');
  assert.equal(map.get('59431076')?.godownKey, 'om_shatish');

  const mapped56 = [
    { godownId: '2331004010030', name: 'ओम सतीश वेयरहाउस सिलपटी शाहपुर', distanceKm: 30 },
    { godownId: '2331001004', name: 'स्वनिर्मित गोदाम बैतूल', distanceKm: 67 },
    { godownId: '23310010240', name: 'विनायकम वे०हा० साकादेही', distanceKm: 56 },
  ];
  const resolved56 = resolveActiveMappedGodowns(mapped56, map.get('59431056'));
  assert.equal(resolved56.activeGodowns.length, 1);
  assert.equal(resolved56.activeGodowns[0].godownId, '2331001004');
  assert.equal(resolved56.activeGodowns[0].originalPriority, 2);
  assert.equal(resolved56.priorGodowns.length, 2);
  assert.equal(resolveActiveSocietyGodownLabel(mapped56, map.get('59431056')), 'स्वनिर्मित गोदाम बैतूल');

  // Unmatched external AC note godown is still shown as active
  const resolvedExt = resolveActiveMappedGodowns(mapped56, {
    pcId: '59431056',
    godownKey: 'mayank',
    godownName: 'MAYANK WAREHOUSE',
    acNoteNo: '2026133100999',
    transportDateIso: '2026-12-26',
  });
  assert.equal(resolvedExt.activeGodowns.length, 1);
  assert.equal(resolvedExt.activeGodowns[0].name, 'मयंक वे०हा० बडोरा बैतूल');
  assert.equal(resolvedExt.priorGodowns.length, 3);

  // Zero AC notes falls back to mappedGodowns[0]
  const resolvedNone = resolveActiveMappedGodowns(mapped56, null);
  assert.equal(resolvedNone.activeGodowns.length, 1);
  assert.equal(resolvedNone.activeGodowns[0].godownId, '2331004010030');
  assert.equal(resolvedNone.matchedFromAcNote, false);
});
