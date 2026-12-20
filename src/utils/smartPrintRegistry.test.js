import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SMART_PRINT_STORAGE_KEY,
  MARGIN_PRESETS_MM,
  DEFAULT_PRINT_SETTINGS,
  SMART_PRINT_CATEGORIES,
  SMART_PRINT_ITEMS,
  SMART_PRINT_TEMPLATES,
  getItemById,
  getItemsByCategory,
  reorderSelectedItems,
  toggleCategorySelection,
  applyTemplate,
  filterVisiblePrintItems,
  groupPrintBlocks,
  estimateSmartPrintPages,
  loadSavedTemplates,
  saveCustomTemplate,
  deleteCustomTemplate,
} from './smartPrintRegistry.js';

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

describe('smartPrintRegistry constants & lookup helpers', () => {
  it('defines expected storage key, margin presets, and default print settings', () => {
    assert.equal(SMART_PRINT_STORAGE_KEY, 'euparjan_smart_print_templates_v1');
    assert.deepEqual(MARGIN_PRESETS_MM, { narrow: 6, normal: 10, wide: 16 });
    assert.deepEqual(DEFAULT_PRINT_SETTINGS, {
      orientation: 'landscape',
      paperSize: 'a4',
      margin: 'narrow',
      density: 'compact',
      orgName: 'Office of the Collector (Food & Civil Supplies), District Betul',
      reportTitle: 'KMS 2026-27 Paddy Procurement Review Report',
      notes: '',
      funnelScope: 'all',
      includeHeader: true,
      includeCharts: true,
      includeTables: true,
      includeNotes: true,
      includeTimestamps: true,
      includePageNumbers: true,
    });
  });

  it('registers 26 unique items across 6 valid categories with valid kinds and positive estWeight', () => {
    assert.deepEqual(
      SMART_PRINT_CATEGORIES.map((c) => c.id),
      ['kpis', 'overview', 'exceptions', 'operations', 'analytics', 'reference']
    );
    for (const cat of SMART_PRINT_CATEGORIES) {
      assert.equal(typeof cat.label, 'string');
      assert.ok(cat.label.length > 0);
      assert.equal(typeof cat.description, 'string');
      assert.ok(cat.description.length > 0);
    }

    assert.equal(SMART_PRINT_ITEMS.length, 26);

    const expectedIds = [
      'kpi_procured',
      'kpi_pending_r2t',
      'kpi_transport_pct',
      'kpi_ac_note',
      'kpi_packing',
      'kpi_due_slot',
      'funnel',
      'category_benchmark',
      'gunny_summary',
      'season_target',
      'critical_alerts',
      'queue_zero_proc',
      'queue_r2t',
      'queue_unpacked',
      'portal_discrepancies',
      'center_matrix',
      'transport_breakdown',
      'avg_slot',
      'chart_daily_load',
      'chart_variance',
      'slot_recon',
      'forecast_3d',
      'center_momentum',
      'forecast_calibration',
      'yoy_benchmark',
      'registration_tehsil',
    ];
    assert.deepEqual(
      SMART_PRINT_ITEMS.map((item) => item.id),
      expectedIds
    );
    assert.equal(new Set(SMART_PRINT_ITEMS.map((i) => i.id)).size, 26);

    const categorySet = new Set(SMART_PRINT_CATEGORIES.map((c) => c.id));
    const validKinds = new Set(['kpi', 'section', 'chart', 'table', 'hybrid']);

    for (const item of SMART_PRINT_ITEMS) {
      assert.ok(categorySet.has(item.categoryId), `Invalid categoryId on ${item.id}`);
      assert.ok(validKinds.has(item.kind), `Invalid kind on ${item.id}`);
      assert.equal(typeof item.label, 'string');
      assert.ok(item.label.length > 0);
      assert.equal(typeof item.estWeight, 'number');
      assert.ok(item.estWeight > 0);
    }

    assert.equal(getItemById('yoy_benchmark')?.kind, 'hybrid');
    assert.equal(getItemById('registration_tehsil')?.kind, 'hybrid');
    assert.equal(getItemById('chart_daily_load')?.kind, 'chart');
    assert.equal(getItemById('chart_variance')?.kind, 'chart');
    assert.equal(getItemById('center_matrix')?.kind, 'table');
    assert.equal(getItemById('nonexistent_item'), null);

    assert.equal(getItemsByCategory('kpis').length, 6);
    assert.equal(getItemsByCategory('overview').length, 4);
    assert.equal(getItemsByCategory('exceptions').length, 5);
    assert.equal(getItemsByCategory('operations').length, 2);
    assert.equal(getItemsByCategory('analytics').length, 4);
    assert.equal(getItemsByCategory('reference').length, 5);
    assert.deepEqual(getItemsByCategory('unknown_cat'), []);
  });

  it('defines 6 predefined templates referencing only valid item IDs and correct presets', () => {
    assert.deepEqual(
      SMART_PRINT_TEMPLATES.map((t) => t.id),
      [
        'executive_summary',
        'kpi_report',
        'operational_performance',
        'district_comparative',
        'complete_dashboard',
        'custom',
      ]
    );

    const allValidIds = new Set(SMART_PRINT_ITEMS.map((i) => i.id));
    for (const tpl of SMART_PRINT_TEMPLATES) {
      assert.ok(Array.isArray(tpl.itemIds));
      for (const id of tpl.itemIds) {
        assert.ok(allValidIds.has(id), `Template ${tpl.id} has unknown item ID: ${id}`);
      }
    }

    const complete = applyTemplate('complete_dashboard', DEFAULT_PRINT_SETTINGS);
    assert.equal(complete.selectedIds.length, 26);
    assert.equal(complete.order.length, 26);
    assert.deepEqual(new Set(complete.selectedIds), allValidIds);

    const comparative = applyTemplate('district_comparative', DEFAULT_PRINT_SETTINGS);
    assert.equal(comparative.settings.funnelScope, 'split');
    assert.deepEqual(comparative.selectedIds, [
      'category_benchmark',
      'funnel',
      'yoy_benchmark',
      'registration_tehsil',
    ]);

    const exec = applyTemplate('executive_summary', comparative.settings);
    assert.equal(exec.settings.funnelScope, 'all');
    assert.equal(exec.selectedIds.length, 11);

    const custom = applyTemplate('custom', { ...DEFAULT_PRINT_SETTINGS, notes: 'Keep note' });
    assert.deepEqual(custom.selectedIds, []);
    assert.deepEqual(custom.order, []);
    assert.equal(custom.settings.notes, 'Keep note');
  });
});

describe('reorderSelectedItems', () => {
  it('reorders items immutably and no-ops safely on invalid or equal indices', () => {
    const initial = ['kpi_procured', 'funnel', 'center_matrix', 'yoy_benchmark'];
    const moved = reorderSelectedItems(initial, 1, 3);

    assert.deepEqual(moved, ['kpi_procured', 'center_matrix', 'yoy_benchmark', 'funnel']);
    assert.deepEqual(initial, ['kpi_procured', 'funnel', 'center_matrix', 'yoy_benchmark']);

    const same = reorderSelectedItems(initial, 2, 2);
    assert.deepEqual(same, initial);
    assert.notEqual(same, initial);

    assert.deepEqual(reorderSelectedItems(initial, -1, 2), initial);
    assert.deepEqual(reorderSelectedItems(initial, 0, 10), initial);
    assert.deepEqual(reorderSelectedItems(initial, 1.5, 2), initial);
    assert.deepEqual(reorderSelectedItems(null, 0, 1), []);
  });
});

describe('toggleCategorySelection', () => {
  it('adds missing items in canonical order without duplicates and removes only target category on deselect', () => {
    const initialSelected = ['funnel', 'kpi_transport_pct'];
    const initialOrder = ['funnel', 'kpi_transport_pct'];

    const added = toggleCategorySelection(initialSelected, initialOrder, 'kpis', true);
    assert.deepEqual(added.selectedIds, [
      'funnel',
      'kpi_transport_pct',
      'kpi_procured',
      'kpi_pending_r2t',
      'kpi_ac_note',
      'kpi_packing',
      'kpi_due_slot',
    ]);
    assert.deepEqual(added.order, [
      'funnel',
      'kpi_transport_pct',
      'kpi_procured',
      'kpi_pending_r2t',
      'kpi_ac_note',
      'kpi_packing',
      'kpi_due_slot',
    ]);

    const removed = toggleCategorySelection(added.selectedIds, added.order, 'kpis', false);
    assert.deepEqual(removed.selectedIds, ['funnel']);
    assert.deepEqual(removed.order, ['funnel']);

    const noop = toggleCategorySelection(removed.selectedIds, removed.order, 'unknown', true);
    assert.deepEqual(noop, { selectedIds: ['funnel'], order: ['funnel'] });
  });
});

describe('filterVisiblePrintItems & groupPrintBlocks', () => {
  it('filters chart vs table items according to visibility toggles while retaining hybrid items', () => {
    const selection = [
      'kpi_procured',
      'chart_daily_load',
      'center_matrix',
      'yoy_benchmark',
      'registration_tehsil',
    ];

    const noCharts = filterVisiblePrintItems(selection, {
      ...DEFAULT_PRINT_SETTINGS,
      includeCharts: false,
      includeTables: true,
    });
    assert.deepEqual(
      noCharts.map((i) => i.id),
      ['kpi_procured', 'center_matrix', 'yoy_benchmark', 'registration_tehsil']
    );

    const noTables = filterVisiblePrintItems(selection, {
      ...DEFAULT_PRINT_SETTINGS,
      includeCharts: true,
      includeTables: false,
    });
    assert.deepEqual(
      noTables.map((i) => i.id),
      ['kpi_procured', 'chart_daily_load', 'yoy_benchmark', 'registration_tehsil']
    );
  });

  it('coalesces consecutive kpi items into kpi_grid blocks and keeps other items separate', () => {
    const visible = filterVisiblePrintItems(
      ['kpi_procured', 'kpi_pending_r2t', 'funnel', 'kpi_packing', 'center_matrix'],
      DEFAULT_PRINT_SETTINGS
    );
    const blocks = groupPrintBlocks(visible);

    assert.equal(blocks.length, 4);
    assert.equal(blocks[0].type, 'kpi_grid');
    assert.deepEqual(
      blocks[0].items.map((i) => i.id),
      ['kpi_procured', 'kpi_pending_r2t']
    );
    assert.equal(blocks[1].type, 'item');
    assert.equal(blocks[1].item.id, 'funnel');
    assert.equal(blocks[2].type, 'kpi_grid');
    assert.deepEqual(
      blocks[2].items.map((i) => i.id),
      ['kpi_packing']
    );
    assert.equal(blocks[3].type, 'item');
    assert.equal(blocks[3].item.id, 'center_matrix');
    assert.deepEqual(groupPrintBlocks([]), []);
  });
});

describe('estimateSmartPrintPages', () => {
  it('returns 0 when empty, >= 1 when non-empty, and scales sensibly across density and orientation', () => {
    assert.equal(estimateSmartPrintPages([], DEFAULT_PRINT_SETTINGS), 0);
    assert.equal(
      estimateSmartPrintPages(['chart_daily_load'], {
        ...DEFAULT_PRINT_SETTINGS,
        includeCharts: false,
      }),
      0
    );

    const exec = applyTemplate('executive_summary', DEFAULT_PRINT_SETTINGS).order;
    const compactLandscape = estimateSmartPrintPages(exec, {
      ...DEFAULT_PRINT_SETTINGS,
      density: 'compact',
      orientation: 'landscape',
    });
    const detailedLandscape = estimateSmartPrintPages(exec, {
      ...DEFAULT_PRINT_SETTINGS,
      density: 'detailed',
      orientation: 'landscape',
    });
    const compactPortrait = estimateSmartPrintPages(exec, {
      ...DEFAULT_PRINT_SETTINGS,
      density: 'compact',
      orientation: 'portrait',
    });

    assert.ok(compactLandscape >= 1);
    assert.ok(detailedLandscape >= compactLandscape);
    assert.ok(compactPortrait >= 1);
    assert.notEqual(
      estimateSmartPrintPages(
        applyTemplate('complete_dashboard', DEFAULT_PRINT_SETTINGS).order,
        { ...DEFAULT_PRINT_SETTINGS, orientation: 'landscape' }
      ),
      estimateSmartPrintPages(
        applyTemplate('complete_dashboard', DEFAULT_PRINT_SETTINGS).order,
        { ...DEFAULT_PRINT_SETTINGS, orientation: 'portrait' }
      )
    );
  });
});

describe('template persistence helpers', () => {
  it('loads, saves, updates, and deletes templates safely and handles corrupt JSON or missing storage', () => {
    assert.deepEqual(loadSavedTemplates(null), []);

    const corruptStorage = createMemoryStorage({
      [SMART_PRINT_STORAGE_KEY]: '{not-valid-json',
    });
    assert.deepEqual(loadSavedTemplates(corruptStorage), []);

    const nonArrayStorage = createMemoryStorage({
      [SMART_PRINT_STORAGE_KEY]: JSON.stringify({ hello: 'world' }),
    });
    assert.deepEqual(loadSavedTemplates(nonArrayStorage), []);

    const storage = createMemoryStorage();
    const list1 = saveCustomTemplate(
      [],
      {
        id: 'tpl_1',
        name: 'Collector Weekly Review',
        selectedIds: ['kpi_procured', 'funnel'],
        order: ['kpi_procured', 'funnel'],
        settings: { ...DEFAULT_PRINT_SETTINGS, orientation: 'portrait' },
      },
      storage
    );
    assert.equal(list1.length, 1);
    assert.equal(list1[0].id, 'tpl_1');
    assert.equal(loadSavedTemplates(storage).length, 1);

    // Updating existing ID replaces without duplicating
    const list2 = saveCustomTemplate(
      list1,
      {
        id: 'tpl_1',
        name: 'Collector Weekly Review v2',
        selectedIds: ['kpi_procured', 'funnel', 'center_matrix'],
        order: ['kpi_procured', 'funnel', 'center_matrix'],
        settings: DEFAULT_PRINT_SETTINGS,
      },
      storage
    );
    assert.equal(list2.length, 1);
    assert.equal(list2[0].name, 'Collector Weekly Review v2');

    // Save without storage still works in-memory without throwing
    const list3 = saveCustomTemplate(
      list2,
      {
        id: 'tpl_2',
        name: 'In Memory Only',
        selectedIds: ['kpi_procured'],
        order: ['kpi_procured'],
      },
      null
    );
    assert.equal(list3.length, 2);

    const afterDelete = deleteCustomTemplate(list2, 'tpl_1', storage);
    assert.deepEqual(afterDelete, []);
    assert.deepEqual(loadSavedTemplates(storage), []);

    // Delete with missing storage does not throw
    assert.deepEqual(deleteCustomTemplate(list3, 'tpl_2', null).length, 1);
  });
});
