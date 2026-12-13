const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeTransportDate,
  normalizeTransporterKey,
  resolveGridFromDescriptors,
  parseChallanRowsFromGrid,
  reconcileSocietyTotals,
  mergeSocietyTransportDatabase,
} = require('../lib/society_transport_db');

test('resolveGridFromDescriptors expands rowspan/colspan so omitted grouped cells stay aligned across all 22 columns', () => {
  const descriptors = [
    Array.from({ length: 22 }, (_, i) => ({ text: `H${i}`, rowSpan: 1, colSpan: 1 })),
    [
      { text: '', rowSpan: 2, colSpan: 1 },
      { text: 'In District', rowSpan: 2, colSpan: 1 },
      { text: 'SHRI JYOTI ROAD LINES', rowSpan: 2, colSpan: 1 },
      { text: '11-Dec-2026', rowSpan: 1, colSpan: 1 },
      { text: 'MPWLC', rowSpan: 1, colSpan: 1 },
      { text: 'I235943105620261211195534947', rowSpan: 1, colSpan: 1 },
      { text: '594310560033', rowSpan: 1, colSpan: 1 },
      { text: '9531 GABBAR YADAV', rowSpan: 1, colSpan: 1 },
      { text: 'MH18AA9531', rowSpan: 1, colSpan: 1 },
      { text: 'OM SHATISH WAREHOUSE', rowSpan: 1, colSpan: 1 },
      { text: 'धान सादा', rowSpan: 1, colSpan: 1 },
      { text: 'OM SHATISH WAREHOUSE', rowSpan: 1, colSpan: 1 },
      { text: '260.00', rowSpan: 1, colSpan: 1 },
      { text: '650', rowSpan: 1, colSpan: 1 },
      { text: '2026133100150', rowSpan: 1, colSpan: 1 },
      { text: '260.00', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: 'OM SHATISH WAREHOUSE', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
    ],
    [
      { text: '12-Dec-2026', rowSpan: 1, colSpan: 1 },
      { text: 'MPWLC', rowSpan: 1, colSpan: 1 },
      { text: 'I235943105620261212114221933', rowSpan: 1, colSpan: 1 },
      { text: '594310560036', rowSpan: 1, colSpan: 1 },
      { text: '5340 MAHENDRA UBRALE', rowSpan: 1, colSpan: 1 },
      { text: 'MP19HA5340', rowSpan: 1, colSpan: 1 },
      { text: 'OM SHATISH WAREHOUSE', rowSpan: 1, colSpan: 1 },
      { text: 'धान सादा', rowSpan: 1, colSpan: 1 },
      { text: 'OM SHATISH WAREHOUSE', rowSpan: 1, colSpan: 1 },
      { text: '111.20', rowSpan: 1, colSpan: 1 },
      { text: '278', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
    ],
  ];

  const grid = resolveGridFromDescriptors(descriptors);
  assert.equal(grid[2][1], 'In District');
  assert.equal(grid[2][2], 'SHRI JYOTI ROAD LINES');
  assert.equal(grid[2][3], '12-Dec-2026');
  assert.equal(grid[2][6], '594310560036');
  assert.equal(grid[2][12], '111.20');
});

test('normalizeTransportDate parses DD-MMM-YYYY and DD/MM/YYYY consistently', () => {
  assert.deepEqual(normalizeTransportDate('3-Dec-2026'), { raw: '3-Dec-2026', iso: '2026-12-03' });
  assert.deepEqual(normalizeTransportDate('12/12/2026'), { raw: '12/12/2026', iso: '2026-12-12' });
  assert.deepEqual(normalizeTransportDate(''), { raw: '', iso: null });
});

test('normalizeTransporterKey trims and collapses whitespace in uppercase', () => {
  assert.equal(normalizeTransporterKey('  shri jyoti   road lines '), 'SHRI JYOTI ROAD LINES');
});

test('parseChallanRowsFromGrid filters summary/header rows and maps 22 portal columns accurately', () => {
  const grid = [
    ['', 'जहा परिवहन किया गया(जिला)', 'परिवहनकर्ता का नाम', 'परिवहन दिनांक', '', 'जारी क्रमाँक', 'ट्रक चालान क्रमाँक', 'ड्रईवर का नाम', 'गाडी क्रमाँक', 'जारी गोदाम मालिक/ नं0', 'परिवहन विवरण', '', '', '', 'गोदाम', 'वेब्रिज का नाम', 'भरी गाडी का वज़न', 'ख़ाली गाडी का वज़न', 'WHR मात्रा'],
    ['', 'In District', 'SHRI JYOTI ROAD LINES', '3-Dec-2026', 'MPWLC', 'I23594310562026123171222347', '594310560001', '8860 LOKESH YADAV', 'NL01AJ8860', 'OM SHATISH WAREHOUSE', 'धान सादा', 'OM SHATISH WAREHOUSE', '250.00', '625', '2026133100055', '250.58', '', 'OM SHATISH WAREHOUSE', '', '0.00', '0.00', '0.00'],
    ['', 'योग', '', '', '', '', '', '', '', '', '', '', '250.00', '625', '', '250.58', '', '', '', '0.00'],
    ['', 'कुल', '', '', '', '', '', '', '', '', '', '', '250.00', '625', '', '250.58', '', '', '', '0.00'],
  ];

  const rows = parseChallanRowsFromGrid(grid, {
    pcId: '59431056',
    societyName: 'Ghodadongri',
    pageNumber: 1,
    drillthroughAction: '103iT0R0R0x0:0',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    runId: 'run-1',
    extractedAt: '2026-12-13T12:00:00.000Z',
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].recordKey, '59431056|594310560001');
  assert.equal(rows[0].transporterName, 'SHRI JYOTI ROAD LINES');
  assert.equal(rows[0].transportDateIso, '2026-12-03');
  assert.equal(rows[0].quantityQtl, 250);
  assert.equal(rows[0].bags, 625);
  assert.equal(rows[0].acceptedQtyQtl, 250.58);
  assert.equal(rows[0].vehicleNo, 'NL01AJ8860');
  assert.equal(rows[0].sourceRef.pageNumber, 1);
  assert.equal(rows[0].sourceRef.drillthroughAction, '103iT0R0R0x0:0');
});

test('reconcileSocietyTotals checks quantity/bags/AC totals cleanly', () => {
  const rec = reconcileSocietyTotals(
    [{ quantityQtl: 120.4, bags: 301, acceptedQtyQtl: 120.4 }, { quantityQtl: 79.6, bags: 199, acceptedQtyQtl: 0 }],
    { expectedTcHcQtl: 200, expectedAcQtl: 120.4 }
  );
  assert.equal(rec.challanCount, 2);
  assert.equal(rec.extractedQtyQtl, 200);
  assert.equal(rec.extractedBags, 500);
  assert.equal(rec.extractedAcQtl, 120.4);
  assert.equal(rec.qtyDiffQtl, 0);
  assert.equal(rec.reconciled, true);
});

test('mergeSocietyTransportDatabase deduplicates, updates AC Note fields while preserving firstSeenAt, and preserves data on failed society run', () => {
  const initial = mergeSocietyTransportDatabase(null, {
    runId: 'run-1',
    startedAt: '2026-12-13T10:00:00.000Z',
    finishedAt: '2026-12-13T10:01:00.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431056',
        societyName: 'Ghodadongri',
        expectedTcHcQtl: 250,
        expectedAcQtl: 0,
        pagesScraped: 1,
        status: 'ok',
        challans: [
          {
            recordKey: '59431056|594310560001',
            pcId: '59431056',
            societyName: 'Ghodadongri',
            districtScope: 'In District',
            transporterKey: 'SHRI JYOTI ROAD LINES',
            transporterName: 'SHRI JYOTI ROAD LINES',
            transportDateRaw: '12-Dec-2026',
            transportDateIso: '2026-12-12',
            godownType: 'MPWLC',
            issueNo: 'I2359431056202612120001',
            challanNo: '594310560001',
            driverName: 'RAM',
            vehicleNo: 'MP48H0618',
            issuedGodown: 'OM SHATISH',
            commodity: 'धान सादा',
            destination: 'OM SHATISH',
            quantityQtl: 250,
            bags: 625,
            acNoteNo: '',
            acceptedQtyQtl: 0,
            rejectedQtyQtl: 0,
            receivedGodown: '',
            weighbridgeName: 'OM SHATISH',
            loadedWeight: 0,
            emptyWeight: 0,
            whrQty: 0,
            firstSeenAt: '2026-12-13T10:01:00.000Z',
            lastSeenAt: '2026-12-13T10:01:00.000Z',
            lastRunId: 'run-1',
            sourceRef: { url: 'u', drillthroughAction: '103iT0R0R0x0:0', pageNumber: 1, rowIndex: 1 },
            rawRow: [],
          },
        ],
      },
    ],
  });

  assert.equal(initial.challans.length, 1);
  assert.equal(initial.transporters.length, 1);
  assert.equal(initial.societies['59431056'].reconciled, true);

  const partialFail = mergeSocietyTransportDatabase(initial, {
    runId: 'run-2',
    startedAt: '2026-12-13T11:00:00.000Z',
    finishedAt: '2026-12-13T11:00:30.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431056',
        societyName: 'Ghodadongri',
        expectedTcHcQtl: 250,
        expectedAcQtl: 250,
        pagesScraped: 0,
        status: 'failed',
        error: 'session_expired',
        challans: [],
      },
    ],
  });

  assert.equal(partialFail.challans.length, 1);
  assert.equal(partialFail.societies['59431056'].status, 'stale_retained');
  assert.equal(partialFail.extractionLogs.length, 2);
  assert.equal(partialFail.extractionLogs[1].status, 'failed');

  const updated = mergeSocietyTransportDatabase(partialFail, {
    runId: 'run-3',
    startedAt: '2026-12-13T12:00:00.000Z',
    finishedAt: '2026-12-13T12:01:00.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431056',
        societyName: 'Ghodadongri',
        expectedTcHcQtl: 250,
        expectedAcQtl: 250,
        pagesScraped: 1,
        status: 'ok',
        challans: [
          {
            ...initial.challans[0],
            acNoteNo: '2026133100199',
            acceptedQtyQtl: 250,
            receivedGodown: 'OM SHATISH',
            firstSeenAt: '2026-12-13T12:01:00.000Z',
            lastSeenAt: '2026-12-13T12:01:00.000Z',
            lastRunId: 'run-3',
          },
        ],
      },
    ],
  });

  assert.equal(updated.challans.length, 1);
  assert.equal(updated.challans[0].firstSeenAt, '2026-12-13T10:01:00.000Z');
  assert.equal(updated.challans[0].lastSeenAt, '2026-12-13T12:01:00.000Z');
  assert.equal(updated.challans[0].acNoteNo, '2026133100199');
  assert.equal(updated.societies['59431056'].status, 'ok');
  assert.equal(updated.dailySummary[0].dateIso, '2026-12-12');
});

test('mergeSocietyTransportDatabase marks empty run failed and failed/stale societies unreconciled (reconciledAll=false)', () => {
  const emptyRun = mergeSocietyTransportDatabase(null, {
    runId: 'run-empty',
    startedAt: '2026-12-13T10:00:00.000Z',
    finishedAt: '2026-12-13T10:00:05.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [],
  });
  assert.equal(emptyRun.metadata.status, 'failed');
  assert.equal(emptyRun.metadata.reconciledAll, false);

  const okRun = mergeSocietyTransportDatabase(null, {
    runId: 'run-ok',
    startedAt: '2026-12-13T10:00:00.000Z',
    finishedAt: '2026-12-13T10:01:00.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431056',
        societyName: 'Ghodadongri',
        expectedTcHcQtl: 250,
        expectedAcQtl: 250,
        pagesScraped: 1,
        status: 'ok',
        challans: [
          {
            recordKey: '59431056|594310560001',
            pcId: '59431056',
            societyName: 'Ghodadongri',
            transporterKey: 'TOTAL LOGISTICS PVT LTD',
            transporterName: 'Total Logistics Pvt Ltd',
            transportDateRaw: '12-Dec-2026',
            transportDateIso: '2026-12-12',
            issueNo: 'I2359431056202612120001',
            challanNo: '594310560001',
            quantityQtl: 250,
            bags: 625,
            acceptedQtyQtl: 250,
            firstSeenAt: '2026-12-13T10:01:00.000Z',
            lastSeenAt: '2026-12-13T10:01:00.000Z',
          },
        ],
      },
    ],
  });
  assert.equal(okRun.metadata.reconciledAll, true);

  const staleRun = mergeSocietyTransportDatabase(okRun, {
    runId: 'run-fail',
    startedAt: '2026-12-13T11:00:00.000Z',
    finishedAt: '2026-12-13T11:00:10.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431056',
        societyName: 'Ghodadongri',
        expectedTcHcQtl: 500,
        expectedAcQtl: 250,
        pagesScraped: 0,
        status: 'failed',
        error: 'timeout',
        challans: [],
      },
    ],
  });
  assert.equal(staleRun.societies['59431056'].reconciled, false);
  assert.equal(staleRun.metadata.reconciledAll, false);
});

test('reconcileSocietyTotals flags AC mismatch when expectedAcQtl differs and parseChallanRowsFromGrid preserves transporter named Total Logistics', () => {
  const rec = reconcileSocietyTotals(
    [{ quantityQtl: 250, bags: 625, acceptedQtyQtl: 100 }],
    { expectedTcHcQtl: 250, expectedAcQtl: 250 }
  );
  assert.equal(rec.acDiffQtl, -150);
  assert.equal(rec.reconciled, false);

  const grid = [
    ['', 'In District', 'Total Logistics Pvt Ltd', '3-Dec-2026', 'MPWLC', 'I23594310562026123171222347', '594310560001', 'LOKESH', 'NL01AJ8860', 'OM SHATISH', 'धान सादा', 'OM SHATISH', '250.00', '625', '2026133100055', '250.00', '', 'OM SHATISH', '', '0.00', '0.00', '0.00'],
  ];
  const parsed = parseChallanRowsFromGrid(grid, {
    pcId: '59431056',
    societyName: 'Ghodadongri',
    pageNumber: 1,
    drillthroughAction: '103iT0R0R0x0:0',
    sourceUrl: 'u',
    runId: 'r',
    extractedAt: '2026-12-13T12:00:00.000Z',
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].transporterName, 'Total Logistics Pvt Ltd');
});

test('mergeSocietyTransportDatabase builds truckMaster, tracks maxChallan/maxTrip weights, and flags newly introduced vehicles', () => {
  const run1 = mergeSocietyTransportDatabase(null, {
    runId: 'run-t1',
    startedAt: '2026-12-13T10:00:00.000Z',
    finishedAt: '2026-12-13T10:01:00.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431060',
        societyName: 'Chopna 1',
        expectedTcHcQtl: 264.8,
        expectedAcQtl: 0,
        pagesScraped: 1,
        status: 'ok',
        challans: [
          {
            recordKey: '59431060|594310600007',
            pcId: '59431060',
            societyName: 'Chopna 1',
            transporterKey: 'SHRI JYOTI ROAD LINES',
            transporterName: 'SHRI JYOTI ROAD LINES',
            transportDateRaw: '5-Dec-2026',
            transportDateIso: '2026-12-05',
            issueNo: 'I23594310602026125174149000',
            challanNo: '594310600007',
            vehicleNo: 'MP48H4475',
            receivedGodown: '',
            issuedGodown: 'PURVI WAREHOUSE',
            destination: 'mpwlc purvi',
            quantityQtl: 154.8,
            bags: 387,
            acceptedQtyQtl: 0,
            firstSeenAt: '2026-12-13T10:01:00.000Z',
            lastSeenAt: '2026-12-13T10:01:00.000Z',
          },
          {
            recordKey: '59431060|594310600008',
            pcId: '59431060',
            societyName: 'Chopna 1',
            transporterKey: 'SHRI JYOTI ROAD LINES',
            transporterName: 'SHRI JYOTI ROAD LINES',
            transportDateRaw: '5-Dec-2026',
            transportDateIso: '2026-12-05',
            issueNo: 'I23594310602026125174711000',
            challanNo: '594310600008',
            vehicleNo: 'MP48H4475',
            receivedGodown: '',
            issuedGodown: 'PURVI WAREHOUSE',
            destination: 'PURVI WAREHOUSE',
            quantityQtl: 110,
            bags: 275,
            acceptedQtyQtl: 0,
            firstSeenAt: '2026-12-13T10:01:00.000Z',
            lastSeenAt: '2026-12-13T10:01:00.000Z',
          },
        ],
      },
    ],
  });

  assert.ok(run1.truckMaster && run1.truckMaster.MP48H4475);
  assert.equal(run1.truckMaster.MP48H4475.maxChallanQtyQtl, 154.8);
  assert.equal(run1.truckMaster.MP48H4475.maxTripQtyQtl, 264.8);
  assert.equal(run1.truckMaster.MP48H4475.maxTripBags, 662);
  assert.equal(run1.truckMaster.MP48H4475.isNewInLastRun, true);
  assert.deepEqual(run1.extractionLogs[0].newTruckVehicles, ['MP48H4475']);

  // Second run introduces a NEW truck MP48H0575 and a heavier challan on MP48H4475
  const run2 = mergeSocietyTransportDatabase(run1, {
    runId: 'run-t2',
    startedAt: '2026-12-13T11:00:00.000Z',
    finishedAt: '2026-12-13T11:01:00.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431060',
        societyName: 'Chopna 1',
        expectedTcHcQtl: 764.8,
        expectedAcQtl: 0,
        pagesScraped: 1,
        status: 'ok',
        challans: [
          ...run1.challans,
          {
            recordKey: '59431060|594310600009',
            pcId: '59431060',
            societyName: 'Chopna 1',
            transporterKey: 'SHRI JYOTI ROAD LINES',
            transporterName: 'SHRI JYOTI ROAD LINES',
            transportDateRaw: '6-Dec-2026',
            transportDateIso: '2026-12-06',
            issueNo: 'I23594310602026126110000000',
            challanNo: '594310600009',
            vehicleNo: 'MP48H4475',
            receivedGodown: '',
            issuedGodown: 'PURVI WAREHOUSE',
            destination: 'PURVI WAREHOUSE',
            quantityQtl: 260,
            bags: 650,
            acceptedQtyQtl: 0,
            firstSeenAt: '2026-12-13T11:01:00.000Z',
            lastSeenAt: '2026-12-13T11:01:00.000Z',
          },
          {
            recordKey: '59431060|594310600010',
            pcId: '59431060',
            societyName: 'Chopna 1',
            transporterKey: 'SHRI JYOTI ROAD LINES',
            transporterName: 'SHRI JYOTI ROAD LINES',
            transportDateRaw: '6-Dec-2026',
            transportDateIso: '2026-12-06',
            issueNo: 'I23594310602026126120000000',
            challanNo: '594310600010',
            vehicleNo: 'MP48H0575',
            receivedGodown: '',
            issuedGodown: 'PURVI WAREHOUSE',
            destination: 'PURVI WAREHOUSE',
            quantityQtl: 240,
            bags: 600,
            acceptedQtyQtl: 0,
            firstSeenAt: '2026-12-13T11:01:00.000Z',
            lastSeenAt: '2026-12-13T11:01:00.000Z',
          },
        ],
      },
    ],
  });

  assert.equal(run2.truckMaster.MP48H4475.maxChallanQtyQtl, 260);
  assert.equal(run2.truckMaster.MP48H4475.isNewInLastRun, false);
  assert.equal(run2.truckMaster.MP48H4475.firstSeenRunId, 'run-t1');
  assert.equal(run2.truckMaster.MP48H0575.isNewInLastRun, true);
  assert.deepEqual(run2.extractionLogs[1].newTruckVehicles, ['MP48H0575']);
});
