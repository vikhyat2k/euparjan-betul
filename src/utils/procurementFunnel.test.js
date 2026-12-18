import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildProcurementFunnel } from './procurementFunnel.js';

const mockAnalytics = {
  allCentersCount: 20,
  registration: {
    totals: { paddyReg: 8099, totalReg: 9500, areaHa: 15093.6 },
    filtered: { paddyReg: 8099, totalReg: 9500, areaHa: 15093.6 },
  },
  summary: {
    totalCenters: 20,
    totalSlots: 5641,
    bookedMT: 31000,
    farmersBilled: 2304,
    procuredMT: 14887.15,
    packedMT: 14300,
    unpackedMT: 587.15,
    totalR2tMT: 14300,
    r2tMT: 961.15,
    tcHcMT: 13338.85,
    acceptedMT: 11337.77,
  },
  categoryBreakdown: [
    {
      category: 'society',
      centers: 5,
      totalSlots: 2100,
      bookedMT: 12000,
      farmersBilled: 950,
      procuredMT: 6500,
      packedMT: 6300,
      unpackedMT: 200,
      totalR2tMT: 6300,
      r2tMT: 143.5,
      tcHcMT: 6156.5,
      acceptedMT: 5027.3,
    },
    {
      category: 'godown',
      centers: 15,
      totalSlots: 3541,
      bookedMT: 19000,
      farmersBilled: 1354,
      procuredMT: 8387.15,
      packedMT: 8000,
      unpackedMT: 387.15,
      totalR2tMT: 8000,
      r2tMT: 817.65,
      tcHcMT: 7182.35,
      acceptedMT: 6310.47,
    },
  ],
};

describe('buildProcurementFunnel', () => {
  it('builds all 7 stages in exact order for district scope', () => {
    const funnel = buildProcurementFunnel(mockAnalytics, 'all');
    assert.equal(funnel.scope, 'all');
    assert.equal(funnel.centersCount, 20);
    assert.deepEqual(
      funnel.stages.map((s) => s.id),
      ['registered', 'booked', 'sold_farmers', 'procured', 'packed_r2t', 'lifted', 'ac_accepted']
    );

    const [reg, booked, sold, proc, r2t, lifted, ac] = funnel.stages;
    assert.equal(reg.value, 8099);
    assert.match(reg.subLabel, /8,099 Paddy Reg/);
    assert.equal(booked.value, 5641);
    assert.equal(booked.qtyMT, 31000);
    assert.equal(booked.targetModule, 'slot');
    assert.equal(sold.value, 2304);
    assert.equal(sold.targetModule, 'procurement');
    assert.equal(proc.value, 14887.15);
    assert.equal(proc.targetModule, 'procurement');
    assert.equal(r2t.value, 14300);
    assert.equal(r2t.targetModule, 'transportmapping');
    assert.equal(lifted.value, 13338.85);
    assert.equal(lifted.targetModule, 'societytransport');
    assert.equal(ac.value, 11337.77);
    assert.equal(ac.targetModule, 'pendingac');
    assert.ok(Math.abs(ac.gapMT - (13338.85 - 11337.77)) < 0.01);
  });

  it('scopes stages 2-7 to society or godown while marking registered as district pool', () => {
    const soc = buildProcurementFunnel(mockAnalytics, 'society');
    assert.equal(soc.centersCount, 5);
    assert.equal(soc.stages[0].isDistrictPool, true);
    assert.equal(soc.stages[1].value, 2100);
    assert.equal(soc.stages[1].qtyMT, 12000);
    assert.equal(soc.stages[2].value, 950);
    assert.equal(soc.stages[3].value, 6500);
    assert.equal(soc.stages[5].value, 6156.5);
    assert.equal(soc.stages[6].value, 5027.3);

    const gdw = buildProcurementFunnel(mockAnalytics, 'godown');
    assert.equal(gdw.centersCount, 15);
    assert.equal(gdw.stages[3].value, 8387.15);
    assert.equal(gdw.stages[6].value, 6310.47);
  });

  it('handles zero/empty analytics safely without NaN', () => {
    const empty = buildProcurementFunnel({}, 'all');
    assert.equal(empty.stages.length, 7);
    for (const st of empty.stages) {
      assert.equal(Number.isNaN(st.value), false);
      assert.equal(Number.isNaN(st.barPct), false);
      if (st.stepPct !== null) assert.equal(Number.isNaN(st.stepPct), false);
    }
  });
});
