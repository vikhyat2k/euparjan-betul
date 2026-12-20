import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePreArrivalForecast,
  computeForecastCalibration,
  computeCenterMomentum,
  computeGodownAcSla,
  computeFleetUtilization,
} from './productivityAnalytics.js';

test('computePreArrivalForecast aggregates next 3 working days, backlog, and gunny readiness', () => {
  // 2026-12-17 is Thursday; next 3 working days = Thu 17, Fri 18, Mon 21 (skips Sat 19, Sun 20)
  const refDate = new Date(2026, 11, 17);
  const centers = [
    {
      pcId: '59431056',
      shortName: 'Satpura',
      tehsil: 'Ghoradongri',
      category: 'society',
      r2tMT: 180,
      unpackedMT: 10,
      slotsByDate: [
        { date: '17/12/2026', ts: new Date(2026, 11, 17).getTime(), slots: 5, qtyMT: 25 },
        { date: '18/12/2026', ts: new Date(2026, 11, 18).getTime(), slots: 10, qtyMT: 50 },
        { date: '19/12/2026', ts: new Date(2026, 11, 19).getTime(), slots: 2, qtyMT: 10 }, // Sat (still booked if any)
        { date: '21/12/2026', ts: new Date(2026, 11, 21).getTime(), slots: 8, qtyMT: 40 },
        { date: '23/12/2026', ts: new Date(2026, 11, 23).getTime(), slots: 20, qtyMT: 100 }, // Beyond 3 working days
      ],
    },
  ];
  const gunnyRows = [{ pcId: '59431056', balanceBales: 2, daysRemaining: 1.5, level: 'critical' }];
  const res = computePreArrivalForecast({ centers, gunnyRows, referenceDate: refDate, workingDaysAhead: 3 });
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].nextSlots, 25); // 17, 18, 19, 21 within window
  assert.equal(res.rows[0].nextBookedMT, 125);
  assert.equal(res.rows[0].totalLoadMT, 315); // 125 + 180 + 10
  assert.equal(res.rows[0].gunnyStatus, 'critical');
});

test('computeCenterMomentum computes day-over-day delta and flags stalled centers', () => {
  const currentCenters = [
    { pcId: '59431056', shortName: 'Satpura', tehsil: 'Ghoradongri', category: 'society', procuredMT: 100, dueSlots: 20, dueBookedMT: 80 },
    { pcId: '59431059', shortName: 'Sarni', tehsil: 'Ghoradongri', category: 'society', procuredMT: 50, dueSlots: 12, dueBookedMT: 45 },
  ];
  const previousProcData = [
    { center_code: '59431056', total_quantity_qtl: 800 }, // 80 MT -> +20 MT today
    { center_code: '59431059', total_quantity_qtl: 500 }, // 50 MT -> 0 MT today (stalled)
  ];
  const res = computeCenterMomentum({ currentCenters, previousProcData });
  assert.equal(res.totals.deltaMT, 20);
  assert.equal(res.stalledCount, 1);
  assert.equal(res.rows.find((r) => r.pcId === '59431059').isStalled, true);
  assert.equal(res.rows.find((r) => r.pcId === '59431056').isStalled, false);
});

test('computeGodownAcSla buckets pending AC challans by 0-24h, 24-48h, >48h and maps surveyors', () => {
  const refDate = new Date(2026, 11, 17);
  const challans = [
    { challanNo: 'C1', transportDateIso: '2026-12-17', quantityQtl: 250, acceptedQtyQtl: 0, acNoteNo: '', receivedGodown: 'OM SHATISH WAREHOUSE' },
    { challanNo: 'C2', transportDateIso: '2026-12-15', quantityQtl: 260, acceptedQtyQtl: 0, acNoteNo: '', receivedGodown: 'OM SHATISH WAREHOUSE' },
    { challanNo: 'C3', transportDateIso: '2026-12-14', quantityQtl: 200, acceptedQtyQtl: 0, acNoteNo: '', issuedGodown: 'PURVI WAREHOUSE' },
    { challanNo: 'C4', transportDateIso: '2026-12-14', quantityQtl: 200, acceptedQtyQtl: 200, acNoteNo: 'AC1', receivedGodown: 'PURVI WAREHOUSE' },
  ];
  const res = computeGodownAcSla({ challans, referenceDate: refDate });
  assert.equal(res.totals.pendingChallans, 3);
  const om = res.rows.find((r) => r.godownName.includes('SHATISH'));
  const purvi = res.rows.find((r) => r.godownName.includes('PURVI'));
  assert.equal(om.within24hChallans, 1);
  assert.equal(om.within48hChallans, 1);
  assert.equal(purvi.over48hChallans, 1);
  assert.ok(om.surveyor?.name);
});

test('computeFleetUtilization identifies idle trucks active in last 5 days with 0 trips on referenceDate', () => {
  const refDate = new Date(2026, 11, 17);
  const challans = [
    { challanNo: 'C1', pcId: '59431056', vehicleNo: 'MP09HG4071', transportDateIso: '2026-12-16', quantityQtl: 260, receivedGodown: 'OM SHATISH WAREHOUSE' },
    { challanNo: 'C2', pcId: '59431060', vehicleNo: 'UP94T2424', transportDateIso: '2026-12-17', quantityQtl: 280, receivedGodown: 'OM SHATISH WAREHOUSE' },
  ];
  const truckMaster = [
    { vehicleNo: 'MP09HG4071', avgTripQtyQtl: 260, tripCount: 3, challanCount: 3, capacityClass: '24-30 MT (Standard)' },
    { vehicleNo: 'UP94T2424', avgTripQtyQtl: 280, tripCount: 5, challanCount: 5, capacityClass: '30+ MT (Heavy)' },
  ];
  const res = computeFleetUtilization({ challans, truckMaster, referenceDate: refDate, activeWindowDays: 5 });
  assert.equal(res.activeTodayCount, 1);
  assert.equal(res.idleCount, 1);
  assert.equal(res.idleTrucks[0].vehicleNo, 'MP09HG4071');
});

test('computeForecastCalibration trains per-center realization factor from actual vs booked window and scales forecast', () => {
  const refDate = new Date(2026, 11, 18);
  const centers = [
    {
      pcId: '59431056',
      shortName: 'Satpura',
      dueBookedMT: 200,
      procuredMT: 130, // 65% cumulative conversion
      r2tMT: 10,
      unpackedMT: 0,
      slotsByDate: [
        { ts: new Date(2026, 11, 16).getTime(), slots: 10, qtyMT: 50 },
        { ts: new Date(2026, 11, 17).getTime(), slots: 10, qtyMT: 50 }, // in (15 -> 18] eval window
        { ts: new Date(2026, 11, 18).getTime(), slots: 10, qtyMT: 50 }, // in eval window AND next 3d
      ],
    },
  ];
  const previousProcData = [{ center_code: '59431056', total_quantity_qtl: 600 }]; // 60 MT -> 70 MT realized in window vs 150 MT booked (0.467)
  const cal = computeForecastCalibration({
    centers,
    previousProcData,
    prevSnapshotDateYmd: '2026-12-15',
    referenceDate: refDate,
  });
  assert.equal(cal.hasEvalWindow, true);
  const factor = cal.factorMap.get('59431056');
  assert.ok(factor > 0.55 && factor < 0.65);

  const fc = computePreArrivalForecast({
    centers,
    referenceDate: refDate,
    workingDaysAhead: 3,
    calibrationFactors: cal.factorMap,
  });
  assert.equal(fc.rows[0].nextBookedMT, 50);
  assert.equal(Math.round(fc.rows[0].trainedBookedMT * 100) / 100, Math.round(50 * factor * 100) / 100);
});

test('computeForecastCalibration does not report fake 100% accuracy without an independent eval window', () => {
  const refDate = new Date(2026, 11, 20);
  const centers = [
    {
      pcId: '59431056',
      shortName: 'Satpura',
      dueBookedMT: 200,
      procuredMT: 145, // 72.5% cumulative conversion
      slotsByDate: [],
    },
  ];
  const cal = computeForecastCalibration({
    centers,
    previousProcData: [],
    prevSnapshotDateYmd: '',
    referenceDate: refDate,
  });
  assert.equal(cal.hasEvalWindow, false);
  assert.equal(cal.avgAccuracyPct, null);
  assert.equal(cal.rows[0].accuracyPct, null);
  assert.equal(cal.avgRealizationPct, 72.5);
});
