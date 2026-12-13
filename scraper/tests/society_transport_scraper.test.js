const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const XLSX = require('xlsx');
const {
  runIncrementalSocietyTransportScraper,
  parseScraperCliArgs,
  detectAndRunMode1ForDate,
  openSocietyDrillthroughAndAdvance,
  recomputeDateRollups,
  writeExcelWorkbook,
} = require('../society_transport_scraper');

test('parseScraperCliArgs parses mode, date range, reverify, full, and scheduled flags', () => {
  const parsed = parseScraperCliArgs([
    '--headless',
    '--scheduled',
    '--mode=auto',
    '--from=2026-12-01',
    '--to=2026-12-10',
    '--reverify',
  ]);
  assert.deepEqual(parsed, {
    headless: true,
    scheduled: true,
    ignoreSchedule: false,
    mode: 'auto',
    date: null,
    from: '2026-12-01',
    to: '2026-12-10',
    reverify: true,
    full: false,
    slotKey: null,
  });

  const defaults = parseScraperCliArgs([]);
  assert.deepEqual(defaults, {
    headless: false,
    scheduled: false,
    ignoreSchedule: false,
    mode: null,
    date: null,
    from: null,
    to: null,
    reverify: false,
    full: false,
    slotKey: null,
  });

  const withSlot = parseScraperCliArgs(['--scheduled', '--ignore-schedule', '--slot-key=2026-12-13#morning']);
  assert.equal(withSlot.slotKey, '2026-12-13#morning');
  const withSlotSpace = parseScraperCliArgs(['--slot-key', '2026-12-13#night']);
  assert.equal(withSlotSpace.slotKey, '2026-12-13#night');
});

test('Mode 1 fallback to Mode 2 stages page 1 on Society #3 Page 2 failure, keeps DB stale_retained, resumes at Page 2', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-e2e-'));
  try {
    const paths = {
      dbPath: path.join(dir, 'society_transport_db.json'),
      xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
      statePath: path.join(dir, 'transport_scrape_state.json'),
      configPath: path.join(dir, 'transport_sync_config.json'),
      lockPath: path.join(dir, 'transport_scrape.lock'),
    };

    // Seed Society 59431058 prior challan so stale_retained preservation can be verified
    fs.writeFileSync(
      paths.dbPath,
      JSON.stringify({
        metadata: { counts: { societies: 3 } },
        societies: {
          '59431058': {
            pcId: '59431058',
            parentExpectedQtyQtl: 100,
            extractedQtyQtl: 100,
            reconciled: true,
            status: 'ok',
          },
        },
        challans: [
          {
            recordKey: '59431058|OLD1',
            pcId: '59431058',
            societyName: 'S3',
            transportDateIso: '2026-12-12',
            quantityQtl: 100,
            bags: 250,
            acNoteNo: '',
            acceptedQtyQtl: 0,
            rejectedQtyQtl: 0,
            receivedGodown: '',
          },
        ],
        extractionLogs: [],
      })
    );

    const visitedPages = [];
    let failOnce = true;

    const mockAdapter = {
      fetchCumulativeParentSummary: async () => [
        { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 50, expectedAcQtl: 50, drillthroughAction: 'act1', parentPage: 1 },
        { pcId: '59431057', societyName: 'S2', expectedTcHcQtl: 60, expectedAcQtl: 60, drillthroughAction: 'act2', parentPage: 1 },
        { pcId: '59431058', societyName: 'S3', expectedTcHcQtl: 180, expectedAcQtl: 100, drillthroughAction: 'act3', parentPage: 1 },
      ],
      probeAndRunMode1Date: async () => ({
        supported: false,
        reason: 'subreport_ignored_date_filter',
      }),
      scrapeCumulativeSocietyPage: async (soc, pageNum) => {
        visitedPages.push(`${soc.pcId}#p${pageNum}`);
        if (soc.pcId === '59431058' && pageNum === 2 && failOnce) {
          failOnce = false;
          throw new Error('simulated_network_drop');
        }
        const data = {
          '59431056#1': [
            { recordKey: '59431056|1', pcId: '59431056', societyName: 'S1', transportDateIso: '2026-12-13', challanNo: '1', quantityQtl: 50, bags: 125, acNoteNo: 'A1', acceptedQtyQtl: 50 },
          ],
          '59431057#1': [
            { recordKey: '59431057|2', pcId: '59431057', societyName: 'S2', transportDateIso: '2026-12-13', challanNo: '2', quantityQtl: 60, bags: 150, acNoteNo: 'A2', acceptedQtyQtl: 60 },
          ],
          '59431058#1': [
            { recordKey: '59431058|OLD1', pcId: '59431058', societyName: 'S3', transportDateIso: '2026-12-12', challanNo: 'OLD1', quantityQtl: 100, bags: 250, acNoteNo: '', acceptedQtyQtl: 0 },
          ],
          '59431058#2': [
            { recordKey: '59431058|NEW2', pcId: '59431058', societyName: 'S3', transportDateIso: '2026-12-13', challanNo: 'NEW2', quantityQtl: 80, bags: 200, acNoteNo: 'A3', acceptedQtyQtl: 100 },
          ],
        };
        return {
          challans: data[`${soc.pcId}#${pageNum}`],
          totalPages: soc.pcId === '59431058' ? 2 : 1,
          hasNext: soc.pcId === '59431058' && pageNum === 1,
        };
      },
    };

    // Run 1: fails on S3 page 2 after staging page 1; S1 & S2 commit cleanly, S3 retains OLD1 in DB
    const r1 = await runIncrementalSocietyTransportScraper({
      adapter: mockAdapter,
      paths,
      nowDate: new Date('2026-12-13T03:30:00.000Z'),
      syncConfig: { execution: { preferredMode: 'auto', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
    });
    assert.equal(r1.status, 'partial');
    assert.equal(r1.modeUsed, 'mode2_cumulative_fallback');
    assert.equal(r1.fallbackReason, 'subreport_ignored_date_filter');
    const midDb = JSON.parse(fs.readFileSync(paths.dbPath, 'utf8'));
    assert.ok(midDb.challans.some((c) => c.recordKey === '59431058|OLD1'));
    assert.ok(!midDb.challans.some((c) => c.recordKey === '59431058|NEW2'));
    assert.equal(midDb.societies['59431058'].status, 'stale_retained');
    const midState = JSON.parse(fs.readFileSync(paths.statePath, 'utf8'));
    assert.ok(Object.keys(midState.stagedPages).some((k) => k.includes('59431058')));

    // Run 2: skips S1 & S2 (unchanged COMPLETE) AND skips S3 page 1 (staged resume), visits only S3#p2!
    visitedPages.length = 0;
    const r2 = await runIncrementalSocietyTransportScraper({
      adapter: mockAdapter,
      paths,
      nowDate: new Date('2026-12-13T04:00:00.000Z'),
      syncConfig: { execution: { preferredMode: 'auto', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
    });
    assert.equal(r2.status, 'ok');
    assert.deepEqual(visitedPages, ['59431058#p2']);
    const finalDb = JSON.parse(fs.readFileSync(paths.dbPath, 'utf8'));
    assert.equal(finalDb.challans.length, 4);
    assert.equal(finalDb.societies['59431058'].status, 'ok');
    assert.equal(fs.existsSync(paths.xlsxPath), true);
    assert.equal(fs.existsSync(paths.lockPath), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runIncrementalSocietyTransportScraper rejects overlapping lock with zero DB mutation and discards stale stagedPages if expected qty shifted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-lck-'));
  try {
    const paths = {
      dbPath: path.join(dir, 'society_transport_db.json'),
      xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
      statePath: path.join(dir, 'transport_scrape_state.json'),
      configPath: path.join(dir, 'transport_sync_config.json'),
      lockPath: path.join(dir, 'transport_scrape.lock'),
    };
    fs.writeFileSync(paths.dbPath, '{"challans":[]}');
    fs.writeFileSync(
      paths.lockPath,
      JSON.stringify({ pid: process.pid, runId: 'other', startedAt: new Date().toISOString() })
    );
    const locked = await runIncrementalSocietyTransportScraper({
      adapter: { fetchCumulativeParentSummary: async () => [] },
      paths,
    });
    assert.equal(locked.status, 'skipped_locked');
    assert.equal(fs.readFileSync(paths.dbPath, 'utf8'), '{"challans":[]}');
    assert.equal(fs.existsSync(paths.statePath), false);
    fs.rmSync(paths.lockPath);

    // Shifted expectedQtyQtl discards stale staged page 1 and starts fresh from p1
    fs.writeFileSync(
      paths.statePath,
      JSON.stringify({
        schemaVersion: 1,
        stagedPages: {
          'mode2|59431056|p1': {
            mode: 'mode2_cumulative_fallback',
            pcId: '59431056',
            expectedQtyQtl: 50,
            pageNumber: 1,
            totalPages: 2,
            challans: [
              { recordKey: '59431056|X', pcId: '59431056', transportDateIso: '2026-12-13', quantityQtl: 50 },
            ],
          },
        },
        cumulativeSocieties: {
          '59431056': { status: 'IN_PROGRESS', expectedQtyQtl: 50, lastCheckpointPage: 1 },
        },
        dates: {},
        runHistory: [],
      })
    );
    const seen = [];
    const res = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T04:00:00.000Z'),
      syncConfig: { execution: { preferredMode: 'cumulative', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
      adapter: {
        fetchCumulativeParentSummary: async () => [
          { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 75, expectedAcQtl: 75, drillthroughAction: 'a', parentPage: 1 },
        ],
        scrapeCumulativeSocietyPage: async (soc, p) => {
          seen.push(p);
          return {
            challans: [
              {
                recordKey: '59431056|NEW',
                pcId: '59431056',
                societyName: 'S1',
                transportDateIso: '2026-12-13',
                challanNo: 'NEW',
                quantityQtl: 75,
                bags: 188,
                acNoteNo: 'A',
                acceptedQtyQtl: 75,
              },
            ],
            totalPages: 1,
            hasNext: false,
          };
        },
      },
    });
    assert.equal(res.status, 'ok');
    assert.deepEqual(seen, [1]);
    assert.equal(Object.keys(res.state.stagedPages).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('detectAndRunMode1ForDate validates child dates strictly and triggers subreport_ignored_date_filter on leaked dates', async () => {
  const makeDescriptorRow = (dateText, challanNo, qty, acQty) => [
    { text: '1', rowSpan: 1, colSpan: 1 },
    { text: 'In District', rowSpan: 1, colSpan: 1 },
    { text: 'TRANSPORTER A', rowSpan: 1, colSpan: 1 },
    { text: dateText, rowSpan: 1, colSpan: 1 },
    { text: 'MPWLC', rowSpan: 1, colSpan: 1 },
    { text: `I235943105620261213120000001`, rowSpan: 1, colSpan: 1 },
    { text: challanNo, rowSpan: 1, colSpan: 1 },
    { text: 'DRIVER', rowSpan: 1, colSpan: 1 },
    { text: 'MP48H0575', rowSpan: 1, colSpan: 1 },
    { text: 'GODOWN1', rowSpan: 1, colSpan: 1 },
    { text: 'धान सादा', rowSpan: 1, colSpan: 1 },
    { text: 'GODOWN1', rowSpan: 1, colSpan: 1 },
    { text: qty, rowSpan: 1, colSpan: 1 },
    { text: '100', rowSpan: 1, colSpan: 1 },
    { text: 'AC1', rowSpan: 1, colSpan: 1 },
    { text: acQty, rowSpan: 1, colSpan: 1 },
    { text: '0', rowSpan: 1, colSpan: 1 },
    { text: 'GODOWN1', rowSpan: 1, colSpan: 1 },
    { text: '', rowSpan: 1, colSpan: 1 },
    { text: '0', rowSpan: 1, colSpan: 1 },
    { text: '0', rowSpan: 1, colSpan: 1 },
    { text: '0', rowSpan: 1, colSpan: 1 },
  ];

  const buildMockPage = (childDateDisplay) => {
    let viewMode = 'parent';
    const filledValues = {};
    const makeLocator = (sel) => ({
      first: () => ({
        count: async () => (sel === '#RadioButton2' || sel === '#Button1' || sel === '#ddlDistrict' ? 1 : 0),
        isVisible: async () => true,
        isEnabled: async () => true,
        isChecked: async () => false,
        evaluate: async () => true,
        click: async () => {
          if (sel === '#Button1') viewMode = 'parent';
        },
        fill: async (val) => {
          filledValues[sel] = val;
        },
      }),
    });

    const reportFrame = {
      content: async () => '<html><body>ok</body></html>',
      evaluate: async (fn) => {
        const src = fn.toString();
        if (src.includes('AsyncWait') || src.includes('WaitControl')) {
          return false;
        }
        if (src.includes('ActionHandler')) {
          return [
            {
              pcId: '59431056',
              societyName: '59431056 S1',
              expectedTcHcText: '50.00',
              expectedAcText: '50.00',
              drillthroughAction: '103iT0R0R0x0:0',
            },
          ];
        }
        if (src.includes('a[onclick*=')) {
          viewMode = 'detail';
          return true;
        }
        if (src.includes('जहा परिवहन किया गया')) {
          return [
            Array.from({ length: 22 }, (_, i) => ({
              text: i === 11 ? 'जहा परिवहन किया गया' : `H${i}`,
              rowSpan: 1,
              colSpan: 1,
            })),
            makeDescriptorRow(childDateDisplay, '594310560001', '50.00', '50.00'),
          ];
        }
        if (src.includes('103iT0R0R0x')) {
          return viewMode === 'parent';
        }
        if (src.includes('अनाज परिवहन एवं परिवहनकर्ता की जानकारी')) {
          return viewMode === 'detail';
        }
        if (src.includes('CurrentPage')) {
          return { currentPage: 1, totalPages: 1 };
        }
        return false;
      },
      locator: makeLocator,
    };

    return {
      url: () => 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/Reports/frm_rpt_CenterTypeWise_procurD.aspx',
      title: async () => 'Report',
      isClosed: () => false,
      goto: async () => {},
      selectOption: async () => {},
      waitForLoadState: async () => {},
      waitForTimeout: async () => {},
      waitForFunction: async () => {},
      content: async () => '<html></html>',
      frames: () => [reportFrame],
      locator: makeLocator,
      evaluate: async (fn) => {
        const src = fn.toString();
        if (src.includes('AsyncWait') || src.includes('WaitControl')) {
          return false;
        }
        if (src.includes('document.body ? document.body.innerText')) {
          return 'ok';
        }
        if (src.includes('txtFromDate') || src.includes('detectMode1DateControls')) {
          return {
            found: true,
            fromSelector: '#txtFromDate',
            toSelector: '#txtToDate',
            fromType: 'text',
            toType: 'text',
          };
        }
        if (src.includes('CurrentPage')) {
          return { currentPage: 1, totalPages: 1 };
        }
        return false;
      },
      _filledValues: filledValues,
    };
  };

  // Off-date row ("11-Dec-2026" when querying "2026-12-13") must reject Mode 1 cleanly
  const leaked = await detectAndRunMode1ForDate(
    buildMockPage('11-Dec-2026'),
    { CENTER_TYPE_PROC_URL: 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/Reports/frm_rpt_CenterTypeWise_procurD.aspx' },
    '2026-12-13',
    'run_m1_leak',
    {}
  );
  assert.equal(leaked.supported, false);
  assert.equal(leaked.reason, 'subreport_ignored_date_filter');

  // Matching date row ("13-Dec-2026") passes strict validation
  const okPage = buildMockPage('13-Dec-2026');
  const valid = await detectAndRunMode1ForDate(
    okPage,
    { CENTER_TYPE_PROC_URL: 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/Reports/frm_rpt_CenterTypeWise_procurD.aspx' },
    '2026-12-13',
    'run_m1_ok',
    {}
  );
  assert.equal(valid.supported, true);
  assert.equal(valid.perSociety.length, 1);
  assert.equal(valid.perSociety[0].challans[0].transportDateIso, '2026-12-13');
});

test('Mode 1 success merges date slice without overwriting prior historical dates and Mode 2 skips unchanged COMPLETE societies', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-m1-'));
  try {
    const paths = {
      dbPath: path.join(dir, 'society_transport_db.json'),
      xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
      statePath: path.join(dir, 'transport_scrape_state.json'),
      configPath: path.join(dir, 'transport_sync_config.json'),
      lockPath: path.join(dir, 'transport_scrape.lock'),
    };

    fs.writeFileSync(
      paths.dbPath,
      JSON.stringify({
        metadata: { counts: { societies: 1 } },
        societies: {
          '59431056': {
            pcId: '59431056',
            name: 'S1',
            parentExpectedQtyQtl: 50,
            parentExpectedAcQtl: 50,
            extractedQtyQtl: 50,
            extractedAcQtl: 50,
            reconciled: true,
            status: 'ok',
          },
        },
        challans: [
          {
            recordKey: '59431056|PREV1',
            pcId: '59431056',
            societyName: 'S1',
            transportDateIso: '2026-12-10',
            challanNo: 'PREV1',
            quantityQtl: 50,
            bags: 125,
            acNoteNo: 'AC_PREV',
            acceptedQtyQtl: 50,
            rejectedQtyQtl: 0,
          },
        ],
        extractionLogs: [],
      })
    );

    fs.writeFileSync(
      paths.statePath,
      JSON.stringify({
        schemaVersion: 1,
        lastFullReverifyAt: '2026-12-12T03:00:00.000Z',
        cumulativeSocieties: {
          '59431056': { pcId: '59431056', status: 'COMPLETE', expectedQtyQtl: 120, expectedAcQtl: 120, reconciled: true },
        },
        dates: {
          '2026-12-10': {
            dateIso: '2026-12-10',
            status: 'COMPLETE',
            hasPendingAc: false,
            societies: { '59431056': { pcId: '59431056', status: 'COMPLETE' } },
          },
        },
        stagedPages: {},
        runHistory: [],
      })
    );

    const res = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T04:00:00.000Z'),
      cliOptions: { date: '2026-12-13' },
      syncConfig: { execution: { preferredMode: 'auto', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
      adapter: {
        fetchCumulativeParentSummary: async () => [
          { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 120, expectedAcQtl: 120, drillthroughAction: 'act1', parentPage: 1 },
        ],
        probeAndRunMode1Date: async (dateIso) => ({
          supported: true,
          perSociety: [
            {
              pcId: '59431056',
              societyName: 'S1',
              expectedTcHcQtl: 70,
              expectedAcQtl: 70,
              totalPages: 1,
              pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
              challans: [
                {
                  recordKey: '59431056|DAY13',
                  pcId: '59431056',
                  societyName: 'S1',
                  transportDateIso: dateIso,
                  challanNo: 'DAY13',
                  quantityQtl: 70,
                  bags: 175,
                  acNoteNo: 'AC_13',
                  acceptedQtyQtl: 70,
                },
              ],
            },
          ],
        }),
      },
    });

    assert.equal(res.status, 'ok');
    assert.equal(res.modeUsed, 'mode1_date_filter');
    assert.equal(res.db.challans.length, 2);
    assert.ok(res.db.challans.some((c) => c.recordKey === '59431056|PREV1'));
    assert.ok(res.db.challans.some((c) => c.recordKey === '59431056|DAY13'));
    assert.equal(res.state.dates['2026-12-13'].status, 'COMPLETE');

    // Second run with no changes and empty queue (trailingDays: 0, no pending AC, already COMPLETE) skips with zero DB writes
    const mtimeBefore = fs.statSync(paths.dbPath).mtimeMs;
    const skipped = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T04:05:00.000Z'),
      syncConfig: {
        reverification: { trailingDays: 0, periodicFullVerifyDays: 7 },
        execution: { preferredMode: 'cumulative' },
      },
      adapter: {
        fetchCumulativeParentSummary: async () => [
          { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 120, expectedAcQtl: 120, drillthroughAction: 'act1', parentPage: 1 },
        ],
        scrapeCumulativeSocietyPage: async () => {
          throw new Error('should_not_scrape_unchanged_society');
        },
      },
    });
    assert.equal(skipped.status, 'skipped_up_to_date');
    assert.equal(fs.statSync(paths.dbPath).mtimeMs, mtimeBefore);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeExcelWorkbook exports Society_Day_Wise and Completeness_Status sheets alongside existing sheets', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-xlsx-'));
  try {
    const xlsxPath = path.join(dir, 'report.xlsx');
    const db = {
      metadata: {
        season: 'KMS 2026-27',
        district: 'बैतूल (Betul)',
        sourceUrl: 'https://example.test',
        centerType: 'समिति स्तरीय',
        reportType: 'आज तक',
        lastExtractedAt: '2026-12-13T04:00:00.000Z',
        status: 'ok',
        reconciledAll: true,
        counts: { societies: 1, transporters: 1, challans: 2, vehicles: 1, godowns: 1 },
      },
      societies: {
        '59431056': {
          pcId: '59431056',
          name: 'S1',
          parentExpectedQtyQtl: 200,
          extractedQtyQtl: 200,
          qtyDiffQtl: 0,
          extractedAcQtl: 100,
          extractedBags: 500,
          challanCount: 2,
          pagesScraped: 1,
          reconciled: true,
          status: 'ok',
          lastExtractedAt: '2026-12-13T04:00:00.000Z',
        },
      },
      transporters: [],
      truckMaster: {},
      dailySummary: [],
      challans: [
        {
          recordKey: '59431056|1',
          pcId: '59431056',
          societyName: 'S1',
          transportDateIso: '2026-12-13',
          transportDateRaw: '13-Dec-2026',
          transporterName: 'T1',
          challanNo: '1',
          issueNo: 'I235943105620261213100000001',
          vehicleNo: 'MP48H0575',
          receivedGodown: 'G1',
          quantityQtl: 100,
          bags: 250,
          acNoteNo: 'AC1',
          acceptedQtyQtl: 100,
          rejectedQtyQtl: 0,
        },
        {
          recordKey: '59431056|2',
          pcId: '59431056',
          societyName: 'S1',
          transportDateIso: '2026-12-13',
          transportDateRaw: '13-Dec-2026',
          transporterName: 'T1',
          challanNo: '2',
          issueNo: 'I235943105620261213100500002',
          vehicleNo: 'MP48H0575',
          receivedGodown: 'G1',
          quantityQtl: 100,
          bags: 250,
          acNoteNo: '',
          acceptedQtyQtl: 0,
          rejectedQtyQtl: 0,
        },
      ],
      extractionLogs: [],
    };
    const scrapeState = {
      dates: {
        '2026-12-13': {
          dateIso: '2026-12-13',
          status: 'COMPLETE',
          sourceMode: 'mode2_cumulative_fallback',
          hasPendingAc: true,
          lastVerifiedAt: '2026-12-13T04:00:00.000Z',
          societies: {
            '59431056': {
              pcId: '59431056',
              societyName: 'S1',
              status: 'COMPLETE',
              sourceMode: 'mode2_cumulative_fallback',
              pagesCompleted: 1,
              totalPages: 1,
              retryCount: 0,
              expectedQtyQtl: 200,
              extractedQtyQtl: 200,
              expectedAcQtl: 100,
              extractedAcQtl: 100,
              reconciled: true,
              lastVerifiedAt: '2026-12-13T04:00:00.000Z',
            },
          },
        },
      },
    };

    writeExcelWorkbook(db, xlsxPath, scrapeState);
    const wb = XLSX.readFile(xlsxPath);
    for (const sheet of [
      'Summary',
      'Society_Wise',
      'Transporter_Wise',
      'Truck_Master',
      'Date_Wise',
      'Society_Day_Wise',
      'All_Challans',
      'Extraction_Logs',
      'Completeness_Status',
    ]) {
      assert.ok(wb.SheetNames.includes(sheet), `Missing expected sheet: ${sheet}`);
    }

    const sdwRows = XLSX.utils.sheet_to_json(wb.Sheets.Society_Day_Wise);
    assert.equal(sdwRows.length, 1);
    assert.equal(sdwRows[0]['PC ID'], '59431056');
    assert.equal(sdwRows[0]['Dispatched (Qtl)'], 200);
    assert.equal(sdwRows[0]['AC Accepted (Qtl)'], 100);
    assert.equal(sdwRows[0]['Pending AC (Qtl)'], 100);
    assert.equal(sdwRows[0]['Truck Trips'], 1);

    const compRows = XLSX.utils.sheet_to_json(wb.Sheets.Completeness_Status);
    assert.equal(compRows.length, 1);
    assert.equal(compRows[0]['Date (ISO)'], '2026-12-13');
    assert.equal(compRows[0].Status, 'COMPLETE');
    assert.equal(compRows[0]['Pending AC Date'], 'YES');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runIncrementalSocietyTransportScraper respects --scheduled outside window, allows --ignore-schedule, and invalidates shifted page count on resume', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-sch-'));
  try {
    const paths = {
      dbPath: path.join(dir, 'society_transport_db.json'),
      xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
      statePath: path.join(dir, 'transport_scrape_state.json'),
      configPath: path.join(dir, 'transport_sync_config.json'),
      lockPath: path.join(dir, 'transport_scrape.lock'),
    };
    fs.writeFileSync(paths.dbPath, '{"challans":[]}');

    // 14:00 IST (08:30 UTC) is outside 08:00-10:00 & 22:00-24:00 IST windows
    const skipped = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T08:30:00.000Z'),
      cliOptions: { scheduled: true, ignoreSchedule: false },
      adapter: {
        fetchCumulativeParentSummary: async () => {
          throw new Error('should_not_fetch_outside_schedule');
        },
      },
    });
    assert.equal(skipped.status, 'skipped_outside_schedule');
    assert.equal(fs.readFileSync(paths.dbPath, 'utf8'), '{"challans":[]}');

    // Seed staged Page 1 claiming totalPages=2, but live Page 2 reveals totalPages=3 (SSRS shifted!) -> must discard and re-scrape from Page 1
    fs.writeFileSync(
      paths.statePath,
      JSON.stringify({
        schemaVersion: 1,
        stagedPages: {
          'mode2|59431056|p1': {
            mode: 'mode2_cumulative',
            pcId: '59431056',
            expectedQtyQtl: 100,
            expectedAcQtl: 100,
            pageNumber: 1,
            totalPages: 2,
            challans: [
              { recordKey: '59431056|1', pcId: '59431056', transportDateIso: '2026-12-13', challanNo: '1', quantityQtl: 50, bags: 125, acNoteNo: 'A1', acceptedQtyQtl: 50 },
            ],
          },
        },
        cumulativeSocieties: {
          '59431056': { status: 'IN_PROGRESS', expectedQtyQtl: 100, expectedAcQtl: 100, lastCheckpointPage: 1, totalPages: 2 },
        },
        dates: {},
        runHistory: [],
      })
    );

    const visited = [];
    const res = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T08:30:00.000Z'),
      cliOptions: { scheduled: true, ignoreSchedule: true },
      syncConfig: { execution: { preferredMode: 'cumulative', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
      adapter: {
        fetchCumulativeParentSummary: async () => [
          { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 100, expectedAcQtl: 100, drillthroughAction: 'act1', parentPage: 1 },
        ],
        scrapeCumulativeSocietyPage: async (soc, p) => {
          visited.push(p);
          if (p === 1) {
            return {
              challans: [
                { recordKey: '59431056|1', pcId: '59431056', societyName: 'S1', transportDateIso: '2026-12-13', challanNo: '1', quantityQtl: 40, bags: 100, acNoteNo: 'A1', acceptedQtyQtl: 40 },
              ],
              totalPages: 3,
              hasNext: true,
            };
          }
          if (p === 2) {
            return {
              challans: [
                { recordKey: '59431056|2', pcId: '59431056', societyName: 'S1', transportDateIso: '2026-12-13', challanNo: '2', quantityQtl: 30, bags: 75, acNoteNo: 'A2', acceptedQtyQtl: 30 },
              ],
              totalPages: 3,
              hasNext: true,
            };
          }
          return {
            challans: [
              { recordKey: '59431056|3', pcId: '59431056', societyName: 'S1', transportDateIso: '2026-12-13', challanNo: '3', quantityQtl: 30, bags: 75, acNoteNo: 'A3', acceptedQtyQtl: 30 },
            ],
            totalPages: 3,
            hasNext: false,
          };
        },
      },
    });
    assert.equal(res.status, 'ok');
    assert.deepEqual(visited, [2, 1, 2, 3]);
    assert.equal(res.db.challans.length, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Mode 2 re-scrapes COMPLETE society from Page 1 when expectedAcQtl changes or pending-AC challan exists', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-ac-'));
  try {
    const paths = {
      dbPath: path.join(dir, 'society_transport_db.json'),
      xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
      statePath: path.join(dir, 'transport_scrape_state.json'),
      configPath: path.join(dir, 'transport_sync_config.json'),
      lockPath: path.join(dir, 'transport_scrape.lock'),
    };
    fs.writeFileSync(
      paths.dbPath,
      JSON.stringify({
        metadata: { counts: { societies: 1 } },
        societies: {
          '59431056': {
            pcId: '59431056',
            name: 'S1',
            parentExpectedQtyQtl: 100,
            parentExpectedAcQtl: 0,
            extractedQtyQtl: 100,
            extractedAcQtl: 0,
            reconciled: true,
            status: 'ok',
          },
        },
        challans: [
          {
            recordKey: '59431056|1',
            pcId: '59431056',
            societyName: 'S1',
            transportDateIso: '2026-11-01',
            challanNo: '1',
            quantityQtl: 100,
            bags: 250,
            acNoteNo: '',
            acceptedQtyQtl: 0,
          },
        ],
        extractionLogs: [],
      })
    );
    fs.writeFileSync(
      paths.statePath,
      JSON.stringify({
        schemaVersion: 1,
        lastFullReverifyAt: '2026-12-12T03:00:00.000Z',
        cumulativeSocieties: {
          '59431056': { pcId: '59431056', status: 'COMPLETE', expectedQtyQtl: 100, expectedAcQtl: 0, reconciled: true, lastCheckpointPage: 1, totalPages: 1 },
        },
        dates: {
          '2026-11-01': {
            dateIso: '2026-11-01',
            status: 'COMPLETE',
            hasPendingAc: true,
            societies: { '59431056': { pcId: '59431056', status: 'COMPLETE' } },
          },
        },
        stagedPages: {},
        runHistory: [],
      })
    );

    const visited = [];
    const res = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T04:00:00.000Z'),
      syncConfig: { execution: { preferredMode: 'cumulative', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
      adapter: {
        fetchCumulativeParentSummary: async () => [
          { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 100, expectedAcQtl: 100, drillthroughAction: 'act1', parentPage: 1 },
        ],
        scrapeCumulativeSocietyPage: async (soc, p) => {
          visited.push(p);
          return {
            challans: [
              {
                recordKey: '59431056|1',
                pcId: '59431056',
                societyName: 'S1',
                transportDateIso: '2026-11-01',
                challanNo: '1',
                quantityQtl: 100,
                bags: 250,
                acNoteNo: 'AC_LATE',
                acceptedQtyQtl: 100,
              },
            ],
            totalPages: 1,
            hasNext: false,
          };
        },
      },
    });
    assert.equal(res.status, 'ok');
    assert.deepEqual(visited, [1]);
    assert.equal(res.audit.updated, 1);
    assert.equal(res.db.challans[0].acNoteNo, 'AC_LATE');
    assert.equal(res.state.dates['2026-11-01'].hasPendingAc, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('recomputeDateRollups blocks COMPLETE when any cumulative society is not COMPLETE or cumulativeSummary is empty', async () => {
  assert.equal(typeof recomputeDateRollups, 'function');

  const stateWithIncompleteSoc = {
    cumulativeSocieties: {
      '59431056': { pcId: '59431056', status: 'COMPLETE' },
      '59431057': { pcId: '59431057', status: 'FAILED' },
    },
    dates: {
      '2026-12-10': {
        dateIso: '2026-12-10',
        status: 'PENDING',
        sourceMode: 'mode2_cumulative_fallback',
        societies: {
          '59431056': { pcId: '59431056', status: 'COMPLETE' },
        },
      },
    },
  };
  recomputeDateRollups(stateWithIncompleteSoc, { challans: [] }, {
    runId: 'r_rollup_1',
    modeUsed: 'mode2_cumulative_fallback',
    finishedAt: '2026-12-13T04:00:00.000Z',
    targetDates: ['2026-12-10', '2026-12-13'],
    cumulativeSummaryCount: 2,
  });
  assert.notEqual(stateWithIncompleteSoc.dates['2026-12-10'].status, 'COMPLETE');
  assert.equal(stateWithIncompleteSoc.dates['2026-12-10'].status, 'PARTIAL');
  assert.notEqual(stateWithIncompleteSoc.dates['2026-12-13'].status, 'COMPLETE');

  // Empty cumulativeSummary in cumulative mode must not mark empty queued dates COMPLETE
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-empty-cum-'));
  try {
    const paths = {
      dbPath: path.join(dir, 'society_transport_db.json'),
      xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
      statePath: path.join(dir, 'transport_scrape_state.json'),
      configPath: path.join(dir, 'transport_sync_config.json'),
      lockPath: path.join(dir, 'transport_scrape.lock'),
    };
    const emptyRes = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T04:00:00.000Z'),
      syncConfig: { execution: { preferredMode: 'cumulative' } },
      adapter: {
        fetchCumulativeParentSummary: async () => [],
      },
    });
    assert.notEqual(emptyRes.state.dates['2026-12-13']?.status, 'COMPLETE');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Mode 1 returning { supported: true, perSociety: [] } with empty cumulativeSummary must not mark date COMPLETE
  const dirMode1Empty = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-empty-m1-'));
  try {
    const paths = {
      dbPath: path.join(dirMode1Empty, 'society_transport_db.json'),
      xlsxPath: path.join(dirMode1Empty, 'society_transport_report.xlsx'),
      statePath: path.join(dirMode1Empty, 'transport_scrape_state.json'),
      configPath: path.join(dirMode1Empty, 'transport_sync_config.json'),
      lockPath: path.join(dirMode1Empty, 'transport_scrape.lock'),
    };
    const emptyM1Res = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T04:00:00.000Z'),
      cliOptions: { date: '2026-12-13' },
      syncConfig: { execution: { preferredMode: 'auto' } },
      adapter: {
        fetchCumulativeParentSummary: async () => [],
        probeAndRunMode1Date: async () => ({ supported: true, perSociety: [] }),
      },
    });
    assert.notEqual(emptyM1Res.state.dates['2026-12-13']?.status, 'COMPLETE');
  } finally {
    fs.rmSync(dirMode1Empty, { recursive: true, force: true });
  }

  // Incomplete cumulativeSocieties coverage (cumEntries.length < cumulativeSummaryCount) also blocks COMPLETE
  const partialCoverageState = {
    cumulativeSocieties: {
      '59431056': { pcId: '59431056', status: 'COMPLETE' },
    },
    dates: {
      '2026-12-13': { dateIso: '2026-12-13', status: 'PENDING', societies: {} },
    },
  };
  recomputeDateRollups(partialCoverageState, { challans: [] }, {
    runId: 'r_cov',
    modeUsed: 'mode2_cumulative',
    finishedAt: '2026-12-13T04:00:00.000Z',
    targetDates: ['2026-12-13'],
    cumulativeSummaryCount: 2,
  });
  assert.notEqual(partialCoverageState.dates['2026-12-13'].status, 'COMPLETE');
});

test('Mode 2 crash-resume recovers cleanly from Page 1 when totalPages shrinks below startPage', async () => {
  assert.equal(typeof openSocietyDrillthroughAndAdvance, 'function');

  // Direct test: openSocietyDrillthroughAndAdvance marks last_page on targetPage > 1 with isStagedShift = true
  const singlePageMock = {
    url: () => 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/Reports/frm_rpt_CenterTypeWise_procurD.aspx',
    title: async () => 'Report',
    isClosed: () => false,
    goto: async () => {},
    selectOption: async () => {},
    waitForLoadState: async () => {},
    waitForTimeout: async () => {},
    waitForFunction: async () => {},
    content: async () => '<html></html>',
    frames: () => [
      {
        content: async () => '<html></html>',
        evaluate: async (fn) => {
          const src = fn.toString();
          if (src.includes('AsyncWait') || src.includes('WaitControl')) return false;
          if (src.includes('a[onclick*=')) return true;
          if (src.includes('अनाज परिवहन एवं परिवहनकर्ता की जानकारी')) return true;
          if (src.includes('जहा परिवहन किया गया')) return [];
          if (src.includes('CurrentPage')) return { currentPage: 1, totalPages: 1 };
          return false;
        },
        locator: () => ({
          first: () => ({
            count: async () => 1,
            isVisible: async () => true,
            isEnabled: async () => true,
            isChecked: async () => true,
            evaluate: async () => true,
            click: async () => {},
          }),
        }),
      },
    ],
    locator: () => ({
      first: () => ({
        count: async () => 1,
        isVisible: async () => true,
        isEnabled: async () => true,
        isChecked: async () => true,
        evaluate: async () => true,
        click: async () => {},
      }),
    }),
    evaluate: async (fn) => {
      const src = fn.toString();
      if (src.includes('AsyncWait') || src.includes('WaitControl')) return false;
      if (src.includes('document.body ? document.body.innerText')) return 'ok';
      if (src.includes('CurrentPage')) return { currentPage: 1, totalPages: 1 };
      return false;
    },
  };
  await assert.rejects(
    () =>
      openSocietyDrillthroughAndAdvance(
        singlePageMock,
        { CENTER_TYPE_PROC_URL: 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/Reports/frm_rpt_CenterTypeWise_procurD.aspx' },
        { pcId: '59431056', drillthroughAction: 'act1', parentPage: 1 },
        2
      ),
    (err) => err && err.isStagedShift === true && /last_page/.test(err.message)
  );

  // End-to-end Mode 2 crash-resume when totalPages shrank from 2 -> 1
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-shrink-'));
  try {
    const paths = {
      dbPath: path.join(dir, 'society_transport_db.json'),
      xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
      statePath: path.join(dir, 'transport_scrape_state.json'),
      configPath: path.join(dir, 'transport_sync_config.json'),
      lockPath: path.join(dir, 'transport_scrape.lock'),
    };
    fs.writeFileSync(
      paths.statePath,
      JSON.stringify({
        schemaVersion: 1,
        stagedPages: {
          'mode2|59431056|p1': {
            mode: 'mode2_cumulative',
            pcId: '59431056',
            expectedQtyQtl: 100,
            expectedAcQtl: 100,
            pageNumber: 1,
            totalPages: 2,
            challans: [
              { recordKey: '59431056|OLD1', pcId: '59431056', transportDateIso: '2026-12-13', challanNo: 'OLD1', quantityQtl: 50, bags: 125, acNoteNo: 'A1', acceptedQtyQtl: 50 },
            ],
          },
        },
        cumulativeSocieties: {
          '59431056': { status: 'IN_PROGRESS', expectedQtyQtl: 100, expectedAcQtl: 100, lastCheckpointPage: 1, totalPages: 2 },
        },
        dates: {},
        runHistory: [],
      })
    );

    const visited = [];
    const res = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T04:00:00.000Z'),
      syncConfig: { execution: { preferredMode: 'cumulative', maxRetriesPerTask: 3, retryBackoffMs: [10] } },
      adapter: {
        fetchCumulativeParentSummary: async () => [
          { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 100, expectedAcQtl: 100, drillthroughAction: 'act1', parentPage: 1 },
        ],
        scrapeCumulativeSocietyPage: async (soc, p) => {
          visited.push(p);
          if (p === 2) {
            // Exact message without '(last_page|button_disabled)' or '/Failed advancing/' to prove isStagedShift propagates cleanly without retries
            const err = new Error('Pagination failed advancing from page 1 to 2');
            err.isStagedShift = true;
            throw err;
          }
          return {
            challans: [
              {
                recordKey: '59431056|C1',
                pcId: '59431056',
                societyName: 'S1',
                transportDateIso: '2026-12-13',
                challanNo: 'C1',
                quantityQtl: 100,
                bags: 250,
                acNoteNo: 'A1',
                acceptedQtyQtl: 100,
              },
            ],
            totalPages: 1,
            hasNext: false,
          };
        },
      },
    });
    assert.equal(res.status, 'ok');
    assert.deepEqual(visited, [2, 1]);
    assert.equal(res.state.cumulativeSocieties['59431056'].status, 'COMPLETE');
    assert.equal(res.state.cumulativeSocieties['59431056'].totalPages, 1);
    assert.equal(Object.keys(res.state.stagedPages).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Mode 1 failure recovered by Mode 2 fallback produces status ok, reconciledAll true, zero orphaned mode1 stagedPages, and matching audit', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-m1-rec-'));
  try {
    const paths = {
      dbPath: path.join(dir, 'society_transport_db.json'),
      xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
      statePath: path.join(dir, 'transport_scrape_state.json'),
      configPath: path.join(dir, 'transport_sync_config.json'),
      lockPath: path.join(dir, 'transport_scrape.lock'),
    };

    const chS1_12 = { recordKey: '59431056|12', pcId: '59431056', societyName: 'S1', transportDateIso: '2026-12-12', challanNo: '12', quantityQtl: 40, bags: 100, acNoteNo: 'A1', acceptedQtyQtl: 40 };
    const chS1_13 = { recordKey: '59431056|13', pcId: '59431056', societyName: 'S1', transportDateIso: '2026-12-13', challanNo: '13', quantityQtl: 60, bags: 150, acNoteNo: 'A2', acceptedQtyQtl: 60 };
    const chS2_12 = { recordKey: '59431057|22', pcId: '59431057', societyName: 'S2', transportDateIso: '2026-12-12', challanNo: '22', quantityQtl: 30, bags: 75, acNoteNo: 'B1', acceptedQtyQtl: 30 };
    const chS2_13 = { recordKey: '59431057|23', pcId: '59431057', societyName: 'S2', transportDateIso: '2026-12-13', challanNo: '23', quantityQtl: 50, bags: 125, acNoteNo: 'B2', acceptedQtyQtl: 50 };

    const res = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T04:00:00.000Z'),
      cliOptions: { from: '2026-12-12', to: '2026-12-13' },
      syncConfig: { execution: { preferredMode: 'auto', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
      adapter: {
        fetchCumulativeParentSummary: async () => [
          { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 100, expectedAcQtl: 100, drillthroughAction: 'act1', parentPage: 1 },
          { pcId: '59431057', societyName: 'S2', expectedTcHcQtl: 80, expectedAcQtl: 80, drillthroughAction: 'act2', parentPage: 1 },
        ],
        probeAndRunMode1Date: async (dateIso, { stagedHelper }) => {
          if (dateIso === '2026-12-12') {
            await stagedHelper.onPageScraped(
              '2026-12-12',
              { pcId: '59431057', societyName: 'S2', expectedTcHcQtl: 30, expectedAcQtl: 30 },
              1,
              2,
              [chS2_12],
              { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } }
            );
            return {
              supported: true,
              perSociety: [
                {
                  pcId: '59431056',
                  societyName: 'S1',
                  expectedTcHcQtl: 40,
                  expectedAcQtl: 40,
                  totalPages: 1,
                  pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
                  challans: [chS1_12],
                },
                {
                  pcId: '59431057',
                  societyName: 'S2',
                  expectedTcHcQtl: 30,
                  expectedAcQtl: 30,
                  status: 'failed',
                  error: 'mode1_transient_error',
                  challans: [],
                },
              ],
            };
          }
          // Stage a page for S1 on 2026-12-13, then fall back mid-date on S2
          await stagedHelper.onPageScraped('2026-12-13', { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 60, expectedAcQtl: 60 }, 1, 1, [chS1_13], { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } });
          return { supported: false, reason: 'subreport_ignored_date_filter' };
        },
        scrapeCumulativeSocietyPage: async (soc) => {
          if (soc.pcId === '59431056') {
            return { challans: [chS1_12, chS1_13], totalPages: 1, hasNext: false };
          }
          return { challans: [chS2_12, chS2_13], totalPages: 1, hasNext: false };
        },
      },
    });

    assert.equal(res.status, 'ok');
    assert.equal(res.modeUsed, 'mode2_cumulative_fallback');
    assert.equal(res.db.metadata.status, 'ok');
    assert.equal(res.db.metadata.reconciledAll, true);
    assert.equal(Object.keys(res.state.stagedPages).some((k) => k.startsWith('mode1|')), false);
    assert.equal(Object.keys(res.state.stagedPages).length, 0);
    const latestLog = res.db.extractionLogs[res.db.extractionLogs.length - 1];
    assert.deepEqual(res.audit, latestLog.audit);

    // Pure Mode 1 multi-date commit for the same pcId also keeps result.audit aligned with extractionLogs[last].audit
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-m1-multi-'));
    try {
      const paths2 = {
        dbPath: path.join(dir2, 'society_transport_db.json'),
        xlsxPath: path.join(dir2, 'society_transport_report.xlsx'),
        statePath: path.join(dir2, 'transport_scrape_state.json'),
        configPath: path.join(dir2, 'transport_sync_config.json'),
        lockPath: path.join(dir2, 'transport_scrape.lock'),
      };
      const m1Multi = await runIncrementalSocietyTransportScraper({
        paths: paths2,
        nowDate: new Date('2026-12-13T04:00:00.000Z'),
        cliOptions: { from: '2026-12-12', to: '2026-12-13' },
        syncConfig: { execution: { preferredMode: 'auto', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
        adapter: {
          fetchCumulativeParentSummary: async () => [
            { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 100, expectedAcQtl: 100, drillthroughAction: 'act1', parentPage: 1 },
          ],
          probeAndRunMode1Date: async (dateIso) => ({
            supported: true,
            perSociety: [
              {
                pcId: '59431056',
                societyName: 'S1',
                expectedTcHcQtl: dateIso === '2026-12-12' ? 40 : 60,
                expectedAcQtl: dateIso === '2026-12-12' ? 40 : 60,
                totalPages: 1,
                pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
                challans: [dateIso === '2026-12-12' ? chS1_12 : chS1_13],
              },
            ],
          }),
        },
      });
      assert.equal(m1Multi.status, 'ok');
      const m1Log = m1Multi.db.extractionLogs[m1Multi.db.extractionLogs.length - 1];
      assert.deepEqual(m1Multi.audit, m1Log.audit);
      assert.equal(m1Multi.audit.extracted, 2);
    } finally {
      fs.rmSync(dir2, { recursive: true, force: true });
    }

    // Pure Mode 1 (stays mode1_date_filter) where S2 stages a mode1 page then fails, and Mode 2 Step 5 recovers S2:
    // orphaned mode1|*|59431057|p* entries must be cleared from state.stagedPages.
    const dir3 = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-m1-step5-rec-'));
    try {
      const paths3 = {
        dbPath: path.join(dir3, 'society_transport_db.json'),
        xlsxPath: path.join(dir3, 'society_transport_report.xlsx'),
        statePath: path.join(dir3, 'transport_scrape_state.json'),
        configPath: path.join(dir3, 'transport_sync_config.json'),
        lockPath: path.join(dir3, 'transport_scrape.lock'),
      };
      const step5Rec = await runIncrementalSocietyTransportScraper({
        paths: paths3,
        nowDate: new Date('2026-12-13T04:00:00.000Z'),
        cliOptions: { date: '2026-12-12' },
        syncConfig: { execution: { preferredMode: 'auto', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
        adapter: {
          fetchCumulativeParentSummary: async () => [
            { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 40, expectedAcQtl: 40, drillthroughAction: 'act1', parentPage: 1 },
            { pcId: '59431057', societyName: 'S2', expectedTcHcQtl: 30, expectedAcQtl: 30, drillthroughAction: 'act2', parentPage: 1 },
          ],
          probeAndRunMode1Date: async (dateIso, { stagedHelper }) => {
            await stagedHelper.onPageScraped(
              dateIso,
              { pcId: '59431057', societyName: 'S2', expectedTcHcQtl: 30, expectedAcQtl: 30 },
              1,
              2,
              [chS2_12],
              { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } }
            );
            return {
              supported: true,
              perSociety: [
                {
                  pcId: '59431056',
                  societyName: 'S1',
                  expectedTcHcQtl: 40,
                  expectedAcQtl: 40,
                  totalPages: 1,
                  pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
                  challans: [chS1_12],
                },
                {
                  pcId: '59431057',
                  societyName: 'S2',
                  expectedTcHcQtl: 30,
                  expectedAcQtl: 30,
                  status: 'failed',
                  error: 'mode1_transient_error',
                  challans: [],
                },
              ],
            };
          },
          scrapeCumulativeSocietyPage: async (soc) => ({
            challans: soc.pcId === '59431057' ? [chS2_12] : [chS1_12],
            totalPages: 1,
            hasNext: false,
          }),
        },
      });
      assert.equal(step5Rec.status, 'ok');
      assert.equal(step5Rec.modeUsed, 'mode1_date_filter');
      assert.equal(step5Rec.db.metadata.reconciledAll, true);
      assert.equal(Object.keys(step5Rec.state.stagedPages).some((k) => k.startsWith('mode1|')), false);
      assert.equal(Object.keys(step5Rec.state.stagedPages).length, 0);
    } finally {
      fs.rmSync(dir3, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runIncrementalSocietyTransportScraper preserves --slot-key on catch-up and records skipped_outside_schedule without consuming slot', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-slotkey-'));
  try {
    const paths = {
      dbPath: path.join(dir, 'society_transport_db.json'),
      xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
      statePath: path.join(dir, 'transport_scrape_state.json'),
      configPath: path.join(dir, 'transport_sync_config.json'),
      lockPath: path.join(dir, 'transport_scrape.lock'),
    };

    // 1. Outside window without --ignore-schedule -> writes skipped_outside_schedule to runHistory and leaves attemptedSlots empty
    const skippedRes = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T04:31:00.000Z'), // 10:01 IST (just after 08:00-10:00 window close)
      cliOptions: { scheduled: true, ignoreSchedule: false, slotKey: '2026-12-13#morning' },
      adapter: {
        fetchCumulativeParentSummary: async () => {
          throw new Error('should_not_fetch_outside_schedule');
        },
      },
    });
    assert.equal(skippedRes.status, 'skipped_outside_schedule');
    const savedAfterSkip = JSON.parse(fs.readFileSync(paths.statePath, 'utf8'));
    assert.equal(savedAfterSkip.runHistory[savedAfterSkip.runHistory.length - 1]?.status, 'skipped_outside_schedule');
    assert.equal(savedAfterSkip.runHistory[savedAfterSkip.runHistory.length - 1]?.slotKey, '2026-12-13#morning');
    assert.equal(savedAfterSkip.attemptedSlots['2026-12-13#morning'], undefined);

    // 2. Catch-up run with --ignore-schedule and --slot-key -> preserves slotKey in state.runHistory
    const catchupRes = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T05:30:00.000Z'), // 11:00 IST
      cliOptions: { scheduled: true, ignoreSchedule: true, slotKey: '2026-12-13#morning' },
      syncConfig: { execution: { preferredMode: 'cumulative' } },
      adapter: {
        fetchCumulativeParentSummary: async () => [
          { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 50, expectedAcQtl: 50, drillthroughAction: 'act1', parentPage: 1 },
        ],
        scrapeCumulativeSocietyPage: async () => ({
          challans: [
            { recordKey: '59431056|1', pcId: '59431056', societyName: 'S1', transportDateIso: '2026-12-13', challanNo: '1', quantityQtl: 50, bags: 125, acNoteNo: 'A1', acceptedQtyQtl: 50 },
          ],
          totalPages: 1,
          hasNext: false,
        }),
      },
    });
    assert.equal(catchupRes.status, 'ok');
    const lastRun = catchupRes.state.runHistory[catchupRes.state.runHistory.length - 1];
    assert.equal(lastRun.slotKey, '2026-12-13#morning');
    assert.equal(catchupRes.state.attemptedSlots['2026-12-13#morning']?.status, 'ok');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Gate 4 missed_records failure surfaces exact missed count in db.extractionLogs and state.runHistory without double-counting on Mode 1->Mode 2 fallback', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-gate4-missed-'));
  try {
    const paths = {
      dbPath: path.join(dir, 'society_transport_db.json'),
      xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
      statePath: path.join(dir, 'transport_scrape_state.json'),
      configPath: path.join(dir, 'transport_sync_config.json'),
      lockPath: path.join(dir, 'transport_scrape.lock'),
    };

    const ch1 = { recordKey: '59431056|1', pcId: '59431056', societyName: 'S1', transportDateIso: '2026-12-13', challanNo: '1', quantityQtl: 50, bags: 125, acNoteNo: 'A1', acceptedQtyQtl: 50 };
    const ch2 = { recordKey: '59431056|2', pcId: '59431056', societyName: 'S1', transportDateIso: '2026-12-13', challanNo: '2', quantityQtl: 50, bags: 125, acNoteNo: 'A2', acceptedQtyQtl: 50 };

    fs.writeFileSync(
      paths.dbPath,
      JSON.stringify({
        metadata: { counts: { societies: 1, challans: 2 } },
        societies: {
          '59431056': {
            pcId: '59431056',
            name: 'S1',
            parentExpectedQtyQtl: 100,
            parentExpectedAcQtl: 100,
            extractedQtyQtl: 100,
            extractedAcQtl: 100,
            reconciled: true,
            status: 'ok',
          },
        },
        challans: [ch1, ch2],
        extractionLogs: [],
      })
    );

    // Both Mode 1 and Mode 2 return only ch1 (ch2 vanished while expectedQtyQtl stayed 100 -> Gate 4 missed = 1).
    // Replacing Mode 1 failure with Mode 2 failure in the same runId must subtract Mode 1's missed=1 so total missed stays 1.
    const res = await runIncrementalSocietyTransportScraper({
      paths,
      nowDate: new Date('2026-12-13T04:00:00.000Z'),
      cliOptions: { date: '2026-12-13' },
      syncConfig: { execution: { preferredMode: 'auto', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
      adapter: {
        fetchCumulativeParentSummary: async () => [
          { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 100, expectedAcQtl: 100, drillthroughAction: 'act1', parentPage: 1 },
        ],
        probeAndRunMode1Date: async () => ({
          supported: true,
          perSociety: [
            {
              pcId: '59431056',
              societyName: 'S1',
              expectedTcHcQtl: 100,
              expectedAcQtl: 100,
              totalPages: 1,
              pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
              challans: [ch1],
            },
          ],
        }),
        scrapeCumulativeSocietyPage: async () => ({
          challans: [ch1],
          totalPages: 1,
          hasNext: false,
        }),
      },
    });

    assert.equal(res.status, 'failed');
    assert.equal(res.audit.missed, 1);
    const latestLog = res.db.extractionLogs[res.db.extractionLogs.length - 1];
    assert.equal(latestLog.audit.missed, 1);
    assert.equal(latestLog.perSocietyResults[0].audit.missed, 1);
    const latestRun = res.state.runHistory[res.state.runHistory.length - 1];
    assert.equal(latestRun.audit.missed, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
