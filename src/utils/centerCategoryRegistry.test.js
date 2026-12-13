import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCategoryDateYmd,
  createBaselineRegistry,
  resolveCenterCategoryAtDate,
  getCategoryAtImmediatePriorDate,
  detectPortalCategoryDiscrepancies,
} from './centerCategoryRegistry.js';
import { CENTER_CATEGORIES } from '../constants/centerMapping.js';

test('normalizeCategoryDateYmd handles ISO, DD/MM/YYYY, DD-MMM-YYYY, Date without timezone shift', () => {
  assert.equal(normalizeCategoryDateYmd('2026-12-16'), '2026-12-16');
  assert.equal(normalizeCategoryDateYmd('2026-12-16T23:45:00+05:30'), '2026-12-16');
  assert.equal(normalizeCategoryDateYmd('05/12/2026'), '2026-12-05');
  assert.equal(normalizeCategoryDateYmd('3-Dec-2026'), '2026-12-03');
  assert.equal(normalizeCategoryDateYmd(new Date(2026, 11, 13, 0, 5, 0)), '2026-12-13');
  assert.equal(normalizeCategoryDateYmd('', '2026-12-13'), '2026-12-13');
  assert.equal(normalizeCategoryDateYmd(null, '2026-12-13'), '2026-12-13');
});

test('createBaselineRegistry preserves initial categories with zero transitions', () => {
  const reg = createBaselineRegistry(CENTER_CATEGORIES);
  assert.equal(reg.transitions.length, 0);
  const res = resolveCenterCategoryAtDate('59431075', '2026-12-13', reg, CENTER_CATEGORIES);
  assert.equal(res.category, 'godown');
  assert.equal(res.godown, 'समिति गोदाम शाहपुर');
  assert.equal(res.isConvertedAtDate, false);
  const resSoc = resolveCenterCategoryAtDate('59431056', '2026-12-13', reg, CENTER_CATEGORIES);
  assert.equal(resSoc.category, 'society');
  assert.equal(resSoc.isConvertedAtDate, false);
});

test('resolveCenterCategoryAtDate supports repeated G->S->G conversions and inclusive effectiveDate boundaries', () => {
  const reg = {
    schemaVersion: 1,
    centres: {
      '59431075': {
        pcId: '59431075',
        name: 'Shahpur',
        initialCategory: 'godown',
        initialGodown: 'समिति गोदाम शाहपुर',
        initialMappedGodowns: [],
      },
    },
    transitions: [
      {
        id: 't1',
        pcId: '59431075',
        previousCategory: 'godown',
        newCategory: 'society',
        effectiveDate: '2026-12-16',
        recordedAt: '2026-12-16T09:00:00Z',
        status: 'active',
        mappedGodowns: [{ godownId: 'g1', name: 'Gupta Warehouse' }],
      },
      {
        id: 't2',
        pcId: '59431075',
        previousCategory: 'society',
        newCategory: 'godown',
        effectiveDate: '2026-12-24',
        relatedGodown: 'समिति गोदाम शाहपुर (नया)',
        recordedAt: '2026-12-24T10:00:00Z',
        status: 'active',
      },
    ],
  };
  assert.equal(resolveCenterCategoryAtDate('59431075', '2026-12-15', reg).category, 'godown');
  const dec16 = resolveCenterCategoryAtDate('59431075', '2026-12-16', reg);
  assert.equal(dec16.category, 'society');
  assert.equal(dec16.isConvertedAtDate, true);
  assert.equal(dec16.mappedGodowns[0].name, 'Gupta Warehouse');
  assert.equal(resolveCenterCategoryAtDate('59431075', '2026-12-23', reg).category, 'society');
  const dec24 = resolveCenterCategoryAtDate('59431075', '2026-12-24', reg);
  assert.equal(dec24.category, 'godown');
  assert.equal(dec24.godown, 'समिति गोदाम शाहपुर (नया)');
  const regBeforeDec24 = { ...reg, transitions: [reg.transitions[0]] };
  assert.equal(getCategoryAtImmediatePriorDate('59431075', '2026-12-24', regBeforeDec24).category, 'society');
});

test('resolveCenterCategoryAtDate sorts same-day transitions deterministically and respects voided status', () => {
  const regVoided = {
    schemaVersion: 1,
    centres: { '59431075': { pcId: '59431075', name: 'Shahpur', initialCategory: 'godown' } },
    transitions: [
      { id: 't2', pcId: '59431075', previousCategory: 'society', newCategory: 'godown', effectiveDate: '2026-12-16', recordedAt: '2026-12-16T14:00:00Z', status: 'voided' },
      { id: 't1', pcId: '59431075', previousCategory: 'godown', newCategory: 'society', effectiveDate: '2026-12-16', recordedAt: '2026-12-16T09:00:00Z', status: 'active' },
    ],
  };
  assert.equal(resolveCenterCategoryAtDate('59431075', '2026-12-16', regVoided).category, 'society');

  const regSameDayActive = {
    schemaVersion: 1,
    centres: { '59431075': { pcId: '59431075', name: 'Shahpur', initialCategory: 'godown' } },
    transitions: [
      { id: 't2', pcId: '59431075', previousCategory: 'society', newCategory: 'godown', effectiveDate: '2026-12-16', recordedAt: '2026-12-16T14:00:00Z', status: 'active' },
      { id: 't1', pcId: '59431075', previousCategory: 'godown', newCategory: 'society', effectiveDate: '2026-12-16', recordedAt: '2026-12-16T09:00:00Z', status: 'active' },
    ],
  };
  assert.equal(resolveCenterCategoryAtDate('59431075', '2026-12-16', regSameDayActive).category, 'godown');
  assert.equal(getCategoryAtImmediatePriorDate('59431075', '2026-12-16', regSameDayActive).category, 'godown');
});

test('detectPortalCategoryDiscrepancies flags moved and split centres without mutating registry', () => {
  const kmsReports = {
    reports: {
      center_type_godown: {
        rows: [
          ['', 'Betul', 'Shahpur 59431075', '10', '500', '500', '0', '0', '0'],
          ['', 'Betul', 'Chicholi 59431056', '20', '1000', '900', '900', '900', '0'],
        ],
      },
      center_type_society: {
        rows: [
          ['', 'Betul', 'Chicholi 59431056', '15', '800', '800', '800', '800', '0'],
          ['', 'Betul', 'Bhoura 59431074', '12', '400', '400', '400', '400', '0'],
        ],
      },
    },
  };
  const reg = createBaselineRegistry(CENTER_CATEGORIES);
  const alerts = detectPortalCategoryDiscrepancies(kmsReports, reg, '2026-12-13', CENTER_CATEGORIES);
  assert.ok(alerts.some((a) => a.pcId === '59431056' && a.type === 'SPLIT_ON_PORTAL'));
  assert.ok(alerts.some((a) => a.pcId === '59431074' && a.type === 'MOVED_ON_PORTAL' && a.portalCategory === 'society'));
  assert.equal(reg.transitions.length, 0);
});
