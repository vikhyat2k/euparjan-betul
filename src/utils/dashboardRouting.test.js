import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DASHBOARD_PILLARS,
  STATUS_FILTER_OPTIONS,
  resolveDashboardRoute,
  buildDashboardRouteSnapshot,
  getStatusFilterLabel,
  countExceptionItems,
} from './dashboardRouting.js';

describe('dashboardRouting helpers', () => {
  it('maps all 5 pillar IDs to their default { pillar, subTab } pairs', () => {
    assert.deepEqual(
      DASHBOARD_PILLARS.map((p) => p.id),
      ['overview', 'exceptions', 'operations', 'analytics', 'history']
    );

    for (const pillar of DASHBOARD_PILLARS) {
      assert.equal(typeof pillar.label, 'string');
      assert.equal(typeof pillar.shortLabel, 'string');
      assert.ok(pillar.label.length > 0);
      assert.ok(pillar.shortLabel.length > 0);
    }

    assert.deepEqual(resolveDashboardRoute('overview'), { pillar: 'overview', subTab: 'overview' });
    assert.deepEqual(resolveDashboardRoute('exceptions'), { pillar: 'exceptions', subTab: 'exceptions' });
    assert.deepEqual(resolveDashboardRoute('operations'), { pillar: 'operations', subTab: 'matrix' });
    assert.deepEqual(resolveDashboardRoute('analytics'), { pillar: 'analytics', subTab: 'charts' });
    assert.deepEqual(resolveDashboardRoute('history'), { pillar: 'history', subTab: 'yoy' });
  });

  it('maps all legacy dashTab IDs deterministically and defaults invalid inputs to overview', () => {
    assert.deepEqual(resolveDashboardRoute('triage'), { pillar: 'exceptions', subTab: 'exceptions' });
    assert.deepEqual(resolveDashboardRoute('matrix'), { pillar: 'operations', subTab: 'matrix' });
    assert.deepEqual(resolveDashboardRoute('transport'), { pillar: 'operations', subTab: 'transport' });
    assert.deepEqual(resolveDashboardRoute('charts'), { pillar: 'analytics', subTab: 'charts' });
    assert.deepEqual(resolveDashboardRoute('forecast'), { pillar: 'analytics', subTab: 'forecast' });
    assert.deepEqual(resolveDashboardRoute('yoy'), { pillar: 'history', subTab: 'yoy' });
    assert.deepEqual(resolveDashboardRoute('registration'), { pillar: 'history', subTab: 'registration' });
    assert.deepEqual(resolveDashboardRoute('sync'), { pillar: 'history', subTab: 'sync' });

    assert.deepEqual(resolveDashboardRoute(null), { pillar: 'overview', subTab: 'overview' });
    assert.deepEqual(resolveDashboardRoute(undefined), { pillar: 'overview', subTab: 'overview' });
    assert.deepEqual(resolveDashboardRoute(''), { pillar: 'overview', subTab: 'overview' });
    assert.deepEqual(resolveDashboardRoute('unknown'), { pillar: 'overview', subTab: 'overview' });
  });

  it('buildDashboardRouteSnapshot produces backward-compatible snapshot preserving route, statusFilter, and selectedPcId', () => {
    const fromLegacy = buildDashboardRouteSnapshot(
      { dashTab: 'triage', statusFilter: 'r2t', selectedPcId: '101' },
      {}
    );
    assert.deepEqual(fromLegacy, {
      pillar: 'exceptions',
      subTab: 'exceptions',
      dashTab: 'exceptions',
      statusFilter: 'r2t',
      selectedPcId: '101',
    });

    const withRouteAndStatusOverride = buildDashboardRouteSnapshot(fromLegacy, {
      dashTab: 'transport',
      statusFilter: 'all',
      selectedPcId: null,
    });
    assert.deepEqual(withRouteAndStatusOverride, {
      pillar: 'operations',
      subTab: 'transport',
      dashTab: 'transport',
      statusFilter: 'all',
      selectedPcId: null,
    });

    const withPillarOverride = buildDashboardRouteSnapshot(withRouteAndStatusOverride, {
      pillar: 'analytics',
    });
    assert.deepEqual(withPillarOverride, {
      pillar: 'analytics',
      subTab: 'charts',
      dashTab: 'charts',
      statusFilter: 'all',
      selectedPcId: null,
    });

    const withEmptyInputs = buildDashboardRouteSnapshot();
    assert.deepEqual(withEmptyInputs, {
      pillar: 'overview',
      subTab: 'overview',
      dashTab: 'overview',
      statusFilter: 'all',
      selectedPcId: null,
    });
  });

  it('getStatusFilterLabel returns human labels for active status filters and null for all or unknown', () => {
    assert.deepEqual(
      STATUS_FILTER_OPTIONS.map((opt) => opt.id),
      ['all', 'active', 'bottleneck', 'r2t', 'unpacked', 'zero_proc']
    );

    assert.equal(getStatusFilterLabel('active'), 'Procuring');
    assert.equal(getStatusFilterLabel('bottleneck'), 'Bottlenecks');
    assert.equal(getStatusFilterLabel('r2t'), 'Pending for Transport');
    assert.equal(getStatusFilterLabel('unpacked'), 'Unpacked');
    assert.equal(getStatusFilterLabel('zero_proc'), '0 MT');

    assert.equal(getStatusFilterLabel('all'), null);
    assert.equal(getStatusFilterLabel('unknown'), null);
    assert.equal(getStatusFilterLabel(''), null);
    assert.equal(getStatusFilterLabel(null), null);
    assert.equal(getStatusFilterLabel(undefined), null);
  });

  it('countExceptionItems sums all exception queues and portal discrepancies safely', () => {
    assert.equal(
      countExceptionItems(
        {
          zeroProcCenters: [{ pcId: '1' }, { pcId: '2' }],
          r2tBacklogCenters: [{ pcId: '3' }],
          unpackedCenters: [{ pcId: '4' }, { pcId: '5' }, { pcId: '6' }],
        },
        [{ pcId: '7' }]
      ),
      7
    );

    assert.equal(countExceptionItems({}, []), 0);
    assert.equal(countExceptionItems(undefined, undefined), 0);
    assert.equal(countExceptionItems(null, null), 0);
    assert.equal(countExceptionItems({ zeroProcCenters: [{ pcId: '1' }] }), 1);
  });
});
