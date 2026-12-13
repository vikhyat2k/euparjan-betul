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

test('hashChallanPayload and hashPageRows hash mutable payload deterministically while ignoring metadata timestamps', () => {
  const { hashChallanPayload, hashPageRows } = require('../lib/society_transport_db');

  const base = {
    recordKey: '59431056|594310560001',
    pcId: '59431056',
    challanNo: '594310560001',
    quantityQtl: 150,
    bags: 375,
    acNoteNo: '2026133100055',
    acceptedQtyQtl: 150,
    rejectedQtyQtl: 0,
    receivedGodown: 'OM SHATISH WAREHOUSE',
    vehicleNo: 'mp48h0575',
    weighbridgeName: 'WB1',
    whrQty: 0,
    transportDateIso: '2026-12-10',
    firstSeenAt: '2026-12-10T10:00:00.000Z',
    lastSeenAt: '2026-12-10T10:00:00.000Z',
    lastRunId: 'run-1',
    sourceRef: { url: 'u1', pageNumber: 1, rowIndex: 1 },
  };

  const samePayloadDifferentMeta = {
    transportDateIso: '2026-12-10',
    whrQty: '0.00',
    weighbridgeName: 'WB1',
    vehicleNo: 'MP48H0575',
    receivedGodown: ' OM SHATISH WAREHOUSE ',
    rejectedQtyQtl: 0,
    acceptedQtyQtl: '150.00',
    acNoteNo: '2026133100055',
    bags: '375',
    quantityQtl: 150.0,
    challanNo: '594310560001',
    pcId: '59431056',
    recordKey: '59431056|594310560001',
    firstSeenAt: '2026-12-12T10:00:00.000Z',
    lastSeenAt: '2026-12-12T11:00:00.000Z',
    lastRunId: 'run-2',
    sourceRef: { url: 'u2', pageNumber: 2, rowIndex: 9 },
  };

  const h1 = hashChallanPayload(base);
  const h2 = hashChallanPayload(samePayloadDifferentMeta);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.equal(h1, h2);

  const modifiedAc = { ...base, acNoteNo: '2026133100099' };
  assert.notEqual(hashChallanPayload(modifiedAc), h1);

  const p1 = hashPageRows([base]);
  const p2 = hashPageRows([samePayloadDifferentMeta]);
  assert.match(p1, /^[0-9a-f]{64}$/);
  assert.equal(p1, p2);
  assert.notEqual(hashPageRows([modifiedAc]), p1);
  assert.match(hashPageRows([]), /^[0-9a-f]{64}$/);
});

test('computeRecordDiff classifies extracted, updated, duplicate, archived, and missed while preserving firstSeenAt', () => {
  const { computeRecordDiff } = require('../lib/society_transport_db');

  const prior = [
    {
      recordKey: '59431056|1',
      pcId: '59431056',
      challanNo: '1',
      quantityQtl: 100,
      bags: 250,
      acNoteNo: '',
      acceptedQtyQtl: 0,
      rejectedQtyQtl: 0,
      receivedGodown: '',
      vehicleNo: 'MP48H0575',
      weighbridgeName: '',
      whrQty: 0,
      transportDateIso: '2026-12-10',
      firstSeenAt: '2026-12-10T08:00:00.000Z',
      lastSeenAt: '2026-12-10T08:00:00.000Z',
    },
    {
      recordKey: '59431056|2',
      pcId: '59431056',
      challanNo: '2',
      quantityQtl: 50,
      bags: 125,
      acNoteNo: 'AC2',
      acceptedQtyQtl: 50,
      rejectedQtyQtl: 0,
      receivedGodown: 'G1',
      vehicleNo: 'MP48H0618',
      weighbridgeName: '',
      whrQty: 0,
      transportDateIso: '2026-12-10',
      firstSeenAt: '2026-12-10T08:00:00.000Z',
      lastSeenAt: '2026-12-10T08:00:00.000Z',
    },
    {
      recordKey: '59431056|3',
      pcId: '59431056',
      challanNo: '3',
      quantityQtl: 40,
      bags: 100,
      acNoteNo: '',
      acceptedQtyQtl: 0,
      rejectedQtyQtl: 0,
      receivedGodown: '',
      vehicleNo: 'MP48H4475',
      weighbridgeName: '',
      whrQty: 0,
      transportDateIso: '2026-12-10',
      firstSeenAt: '2026-12-10T08:00:00.000Z',
      lastSeenAt: '2026-12-10T08:00:00.000Z',
    },
  ];

  // #1 updated (late AC Note), #2 duplicate (identical payload), #4 extracted (new), #3 vanished while portal expected dropped 190 -> 210? No, wait:
  // First test portal shrink 190 -> 210? Let's make #4 = 60 so 100 + 50 + 60 = 210 vs prev 190, OR without #4: 100 + 50 = 150 vs prev 190 -> #3 archived!
  const nextReconciledArchive = [
    {
      ...prior[0],
      acNoteNo: 'AC1',
      acceptedQtyQtl: 100,
      receivedGodown: 'G1',
      firstSeenAt: '2026-12-12T10:00:00.000Z',
      lastSeenAt: '2026-12-12T10:00:00.000Z',
    },
    {
      ...prior[1],
      firstSeenAt: '2026-12-12T10:00:00.000Z',
      lastSeenAt: '2026-12-12T10:00:00.000Z',
    },
    {
      recordKey: '59431056|4',
      pcId: '59431056',
      challanNo: '4',
      quantityQtl: 30,
      bags: 75,
      acNoteNo: '',
      acceptedQtyQtl: 0,
      rejectedQtyQtl: 0,
      receivedGodown: '',
      vehicleNo: 'NL01AJ8860',
      weighbridgeName: '',
      whrQty: 0,
      transportDateIso: '2026-12-12',
      firstSeenAt: '2026-12-12T10:00:00.000Z',
      lastSeenAt: '2026-12-12T10:00:00.000Z',
    },
  ];

  // Portal expected dropped 190 -> 180 (100+50+30), #3 (40 Qtl) removed by portal
  const archiveDiff = computeRecordDiff(prior, nextReconciledArchive, {
    expectedQtyQtl: 180,
    prevExpectedQtyQtl: 190,
    expectedAcQtl: 150,
  });

  assert.deepEqual(archiveDiff.counts, { extracted: 1, updated: 1, duplicate: 1, archived: 1, missed: 0 });
  assert.equal(archiveDiff.reconciled, true);
  assert.equal(archiveDiff.qtyDiffQtl, 0);
  assert.equal(archiveDiff.acDiffQtl, 0);
  assert.equal(archiveDiff.updated[0].firstSeenAt, '2026-12-10T08:00:00.000Z');
  assert.equal(archiveDiff.duplicate[0].firstSeenAt, '2026-12-10T08:00:00.000Z');
  assert.equal(archiveDiff.extracted[0].firstSeenAt, '2026-12-12T10:00:00.000Z');
  assert.equal(archiveDiff.archived[0].recordKey, '59431056|3');
  assert.equal(archiveDiff.archived[0].removedReason, 'reconciled_portal_removal');

  // If expectedQtyQtl >= prevExpectedQtyQtl when #3 vanishes -> missed (even if qty happened to match)
  const missedDiff = computeRecordDiff(prior, nextReconciledArchive, {
    expectedQtyQtl: 180,
    prevExpectedQtyQtl: 180,
    expectedAcQtl: 150,
  });
  assert.equal(missedDiff.counts.archived, 0);
  assert.equal(missedDiff.counts.missed, 1);
  assert.equal(missedDiff.missed[0].recordKey, '59431056|3');
});

test('verifySocietyCompleteness enforces all 5 gates including vanished record diff vs reconciled portal removal', () => {
  const {
    computeRecordDiff,
    verifySocietyCompleteness,
  } = require('../lib/society_transport_db');

  const prior = [
    { recordKey: '59431056|1', pcId: '59431056', challanNo: '1', quantityQtl: 100, bags: 250, acNoteNo: '', acceptedQtyQtl: 0, rejectedQtyQtl: 0, receivedGodown: '', vehicleNo: 'MP48H0575', weighbridgeName: '', whrQty: 0, firstSeenAt: 't0' },
    { recordKey: '59431056|2', pcId: '59431056', challanNo: '2', quantityQtl: 50, bags: 125, acNoteNo: 'AC2', acceptedQtyQtl: 50, rejectedQtyQtl: 0, receivedGodown: 'G1', vehicleNo: 'MP48H0575', weighbridgeName: '', whrQty: 0, firstSeenAt: 't0' },
  ];

  // Late AC update on #1, #2 vanished unexpectedly without portal expected shrinking
  const missingDrop = verifySocietyCompleteness({
    expectedQtyQtl: 150,
    prevExpectedQtyQtl: 150,
    expectedAcQtl: 150,
    extractedChallans: [{ ...prior[0], acNoteNo: 'AC1', acceptedQtyQtl: 100, receivedGodown: 'G1' }],
    priorChallans: prior,
    pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
    totalPages: 1,
  });
  assert.equal(missingDrop.passed, false);
  assert.equal(missingDrop.diff.counts.missed, 1);

  // Reconciled portal cancellation (#2 cancelled on portal, expected drops 150 -> 100)
  const cancelledOk = verifySocietyCompleteness({
    expectedQtyQtl: 100,
    prevExpectedQtyQtl: 150,
    expectedAcQtl: 100,
    extractedChallans: [{ ...prior[0], acNoteNo: 'AC1', acceptedQtyQtl: 100, receivedGodown: 'G1' }],
    priorChallans: prior,
    pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
    totalPages: 1,
  });
  assert.equal(cancelledOk.passed, true);
  assert.equal(cancelledOk.diff.counts.updated, 1);
  assert.equal(cancelledOk.diff.counts.archived, 1);
  assert.equal(cancelledOk.diff.counts.missed, 0);

  // Incomplete pagination fails Gate 1 even if qty happens to equal
  const partialPages = verifySocietyCompleteness({
    expectedQtyQtl: 100,
    prevExpectedQtyQtl: 100,
    expectedAcQtl: 100,
    extractedChallans: [{ ...prior[0], acNoteNo: 'AC1', acceptedQtyQtl: 100, receivedGodown: 'G1' }],
    priorChallans: prior.slice(0, 1),
    pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
    totalPages: 2,
  });
  assert.equal(partialPages.passed, false);
  assert.ok(partialPages.gateFailures.includes('incomplete_pagination'));

  // Premature pagination stop fails Gate 1 even if pages object matches totalPages
  const stoppedEarly = verifySocietyCompleteness({
    expectedQtyQtl: 100,
    prevExpectedQtyQtl: 100,
    expectedAcQtl: 100,
    extractedChallans: [{ ...prior[0], acNoteNo: 'AC1', acceptedQtyQtl: 100, receivedGodown: 'G1' }],
    priorChallans: prior.slice(0, 1),
    pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
    totalPages: 1,
    paginationStoppedPrematurely: true,
  });
  assert.equal(stoppedEarly.passed, false);
  assert.ok(stoppedEarly.gateFailures.length > 0);

  // Zero-challan society passes only when expectedQtyQtl === 0; non-zero with 0 rows fails Gate 2
  assert.equal(
    verifySocietyCompleteness({ expectedQtyQtl: 0, extractedChallans: [], priorChallans: [], pages: {}, totalPages: 0 }).passed,
    true
  );
  assert.equal(
    verifySocietyCompleteness({ expectedQtyQtl: 40, extractedChallans: [], priorChallans: [], pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 0 } }, totalPages: 1 }).passed,
    false
  );

  // Page entry with status !== PAGE_VERIFIED fails Gate 1
  const failedPage = verifySocietyCompleteness({
    expectedQtyQtl: 100,
    prevExpectedQtyQtl: 100,
    expectedAcQtl: 100,
    extractedChallans: [{ ...prior[0], acNoteNo: 'AC1', acceptedQtyQtl: 100, receivedGodown: 'G1' }],
    priorChallans: prior.slice(0, 1),
    pages: { '1': { status: 'FAILED', rowCount: 1 } },
    totalPages: 1,
  });
  assert.equal(failedPage.passed, false);
  assert.ok(failedPage.gateFailures.includes('incomplete_pagination'));

  // Tolerance boundary: 0.05 Qtl passes Gate 3, 0.06 Qtl fails Gate 3
  const withinTol = verifySocietyCompleteness({
    expectedQtyQtl: 100.05,
    prevExpectedQtyQtl: 100,
    expectedAcQtl: 100,
    extractedChallans: [{ ...prior[0], acNoteNo: 'AC1', acceptedQtyQtl: 100.05, receivedGodown: 'G1' }],
    priorChallans: prior.slice(0, 1),
    pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
    totalPages: 1,
  });
  assert.equal(withinTol.passed, true);

  const outsideTol = verifySocietyCompleteness({
    expectedQtyQtl: 100.06,
    prevExpectedQtyQtl: 100,
    expectedAcQtl: 100,
    extractedChallans: [{ ...prior[0], acNoteNo: 'AC1', acceptedQtyQtl: 100, receivedGodown: 'G1' }],
    priorChallans: prior.slice(0, 1),
    pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
    totalPages: 1,
  });
  assert.equal(outsideTol.passed, false);
  assert.ok(outsideTol.gateFailures.includes('qty_reconciliation_mismatch'));

  assert.equal(typeof computeRecordDiff, 'function');
});

test('commitVerifiedSocietySlice and mergeSocietyTransportDatabase retain archivedChallans separately and record audit totals in extractionLogs', () => {
  const { commitVerifiedSocietySlice, verifySocietyCompleteness } = require('../lib/society_transport_db');

  const seed = mergeSocietyTransportDatabase(null, {
    runId: 'run-seed',
    startedAt: '2026-12-10T10:00:00.000Z',
    finishedAt: '2026-12-10T10:01:00.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431056',
        societyName: 'Ghodadongri',
        expectedTcHcQtl: 150,
        expectedAcQtl: 50,
        pagesScraped: 1,
        status: 'ok',
        challans: [
          {
            recordKey: '59431056|1',
            pcId: '59431056',
            societyName: 'Ghodadongri',
            transporterKey: 'T1',
            transporterName: 'T1',
            transportDateRaw: '10-Dec-2026',
            transportDateIso: '2026-12-10',
            issueNo: 'I2359431056202612100001',
            challanNo: '594310560001',
            vehicleNo: 'MP48H0575',
            quantityQtl: 100,
            bags: 250,
            acNoteNo: '',
            acceptedQtyQtl: 0,
            rejectedQtyQtl: 0,
            receivedGodown: '',
            firstSeenAt: '2026-12-10T10:01:00.000Z',
            lastSeenAt: '2026-12-10T10:01:00.000Z',
          },
          {
            recordKey: '59431056|2',
            pcId: '59431056',
            societyName: 'Ghodadongri',
            transporterKey: 'T1',
            transporterName: 'T1',
            transportDateRaw: '10-Dec-2026',
            transportDateIso: '2026-12-10',
            issueNo: 'I2359431056202612100002',
            challanNo: '594310560002',
            vehicleNo: 'MP48H0575',
            quantityQtl: 50,
            bags: 125,
            acNoteNo: 'AC2',
            acceptedQtyQtl: 50,
            rejectedQtyQtl: 0,
            receivedGodown: 'G1',
            firstSeenAt: '2026-12-10T10:01:00.000Z',
            lastSeenAt: '2026-12-10T10:01:00.000Z',
          },
        ],
      },
      {
        pcId: '59431057',
        societyName: 'Shahpur',
        expectedTcHcQtl: 80,
        expectedAcQtl: 80,
        pagesScraped: 1,
        status: 'ok',
        challans: [
          {
            recordKey: '59431057|1',
            pcId: '59431057',
            societyName: 'Shahpur',
            transporterKey: 'T2',
            transporterName: 'T2',
            transportDateRaw: '10-Dec-2026',
            transportDateIso: '2026-12-10',
            issueNo: 'I2359431057202612100001',
            challanNo: '594310570001',
            vehicleNo: 'MP48H0618',
            quantityQtl: 80,
            bags: 200,
            acNoteNo: 'AC9',
            acceptedQtyQtl: 80,
            rejectedQtyQtl: 0,
            receivedGodown: 'G2',
            firstSeenAt: '2026-12-10T10:01:00.000Z',
            lastSeenAt: '2026-12-10T10:01:00.000Z',
          },
        ],
      },
    ],
  });

  assert.deepEqual(seed.extractionLogs[0].audit, { extracted: 3, updated: 0, duplicate: 0, archived: 0, missed: 0 });
  assert.deepEqual(seed.archivedChallans, []);

  // Reconciled portal removal on 59431056 (#2 cancelled; #1 updated with AC Note) committed via commitVerifiedSocietySlice
  const nextSoc56Challans = [
    {
      ...seed.challans.find((c) => c.recordKey === '59431056|1'),
      acNoteNo: 'AC1',
      acceptedQtyQtl: 100,
      receivedGodown: 'G1',
      firstSeenAt: '2026-12-12T08:00:00.000Z',
      lastSeenAt: '2026-12-12T08:00:00.000Z',
      lastRunId: 'run-inc-1',
    },
  ];
  const ver = verifySocietyCompleteness({
    expectedQtyQtl: 100,
    prevExpectedQtyQtl: 150,
    expectedAcQtl: 100,
    extractedChallans: nextSoc56Challans,
    priorChallans: seed.challans.filter((c) => c.pcId === '59431056'),
    pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
    totalPages: 1,
  });
  assert.equal(ver.passed, true);

  const afterSlice1 = commitVerifiedSocietySlice(
    seed,
    {
      pcId: '59431056',
      societyName: 'Ghodadongri',
      challans: [...ver.diff.extracted, ...ver.diff.updated, ...ver.diff.duplicate],
      archived: ver.diff.archived,
      expectedTcHcQtl: 100,
      expectedAcQtl: 100,
      pagesScraped: 1,
      audit: ver.diff.counts,
    },
    {
      runId: 'run-inc-1',
      startedAt: '2026-12-12T08:00:00.000Z',
      finishedAt: '2026-12-12T08:01:00.000Z',
      sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    }
  );

  // Active challans: #1 (updated, preserving original firstSeenAt) + Shahpur #1; #2 is ONLY in archivedChallans
  assert.equal(afterSlice1.challans.length, 2);
  assert.equal(afterSlice1.challans.some((c) => c.recordKey === '59431056|2'), false);
  const updated1 = afterSlice1.challans.find((c) => c.recordKey === '59431056|1');
  assert.equal(updated1.firstSeenAt, '2026-12-10T10:01:00.000Z');
  assert.equal(updated1.acNoteNo, 'AC1');
  assert.equal(afterSlice1.societies['59431056'].reconciled, true);
  assert.equal(afterSlice1.societies['59431056'].extractedQtyQtl, 100);
  assert.equal(afterSlice1.archivedChallans.length, 1);
  assert.equal(afterSlice1.archivedChallans[0].recordKey, '59431056|2');
  assert.equal(afterSlice1.archivedChallans[0].removedReason, 'reconciled_portal_removal');
  assert.equal(afterSlice1.archivedChallans[0].removedAt, '2026-12-12T08:01:00.000Z');

  // Same runId committing a second verified slice merges audit totals into the same extractionLog entry
  const afterSlice2 = commitVerifiedSocietySlice(
    afterSlice1,
    {
      pcId: '59431057',
      societyName: 'Shahpur',
      challans: [
        {
          ...afterSlice1.challans.find((c) => c.recordKey === '59431057|1'),
          firstSeenAt: '2026-12-12T08:02:00.000Z',
          lastSeenAt: '2026-12-12T08:02:00.000Z',
          lastRunId: 'run-inc-1',
        },
      ],
      archived: [],
      expectedTcHcQtl: 80,
      expectedAcQtl: 80,
      pagesScraped: 1,
      audit: { extracted: 0, updated: 0, duplicate: 1, archived: 0, missed: 0 },
    },
    {
      runId: 'run-inc-1',
      startedAt: '2026-12-12T08:00:00.000Z',
      finishedAt: '2026-12-12T08:02:00.000Z',
      sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    }
  );

  assert.equal(afterSlice2.extractionLogs.length, 2);
  assert.deepEqual(afterSlice2.extractionLogs[1].audit, {
    extracted: 0,
    updated: 1,
    duplicate: 1,
    archived: 1,
    missed: 0,
  });
  assert.equal(afterSlice2.extractionLogs[1].perSocietyResults.length, 2);
  assert.equal(afterSlice2.challans.find((c) => c.recordKey === '59431057|1').firstSeenAt, '2026-12-10T10:01:00.000Z');

  // Also test mergeSocietyTransportDatabase retaining archivedChallans on reconciled portal removal
  const mergedArchive = mergeSocietyTransportDatabase(seed, {
    runId: 'run-merge-archive',
    startedAt: '2026-12-12T09:00:00.000Z',
    finishedAt: '2026-12-12T09:01:00.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431056',
        societyName: 'Ghodadongri',
        expectedTcHcQtl: 100,
        expectedAcQtl: 100,
        pagesScraped: 1,
        status: 'ok',
        challans: nextSoc56Challans,
      },
    ],
  });
  assert.equal(mergedArchive.challans.length, 2);
  assert.equal(mergedArchive.archivedChallans.length, 1);
  assert.equal(mergedArchive.archivedChallans[0].recordKey, '59431056|2');
  assert.equal(mergedArchive.archivedChallans[0].removedReason, 'reconciled_portal_removal');
  assert.deepEqual(mergedArchive.extractionLogs[1].audit, {
    extracted: 0,
    updated: 1,
    duplicate: 0,
    archived: 1,
    missed: 0,
  });

  // If a previously archived challan reappears in a later verified slice, it is removed from archivedChallans
  const restored = commitVerifiedSocietySlice(
    afterSlice2,
    {
      pcId: '59431056',
      societyName: 'Ghodadongri',
      challans: [
        ...afterSlice2.challans.filter((c) => c.pcId === '59431056'),
        {
          ...afterSlice2.archivedChallans[0],
          lastSeenAt: '2026-12-12T10:00:00.000Z',
          lastRunId: 'run-inc-2',
        },
      ],
      archived: [],
      expectedTcHcQtl: 150,
      expectedAcQtl: 150,
      pagesScraped: 1,
      audit: { extracted: 1, updated: 0, duplicate: 1, archived: 0, missed: 0 },
    },
    {
      runId: 'run-inc-2',
      startedAt: '2026-12-12T10:00:00.000Z',
      finishedAt: '2026-12-12T10:01:00.000Z',
      sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    }
  );
  assert.equal(restored.challans.length, 3);
  assert.equal(restored.archivedChallans.length, 0);
});
