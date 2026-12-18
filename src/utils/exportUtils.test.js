import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolvePdfExportOptions,
  buildPdfFooterText,
} from './exportUtils.js';

describe('resolvePdfExportOptions', () => {
  it('preserves exact legacy defaults when options are omitted or boolean', () => {
    assert.deepEqual(resolvePdfExportOptions(), {
      forceSinglePage: false,
      orientation: 'landscape',
      captureWidth: 1320,
      largerText: false,
      marginX: 8,
      topMargin: 8,
      skipDefaultHeader: false,
      showFooter: true,
      showPageNumbers: true,
      hideTimestamp: false,
      safeFooterLabel: 'Euparjan Betul KMS 2026-27',
      footerMargin: 10,
    });

    assert.deepEqual(resolvePdfExportOptions(true), {
      forceSinglePage: true,
      orientation: 'landscape',
      captureWidth: 1320,
      largerText: false,
      marginX: 8,
      topMargin: 8,
      skipDefaultHeader: false,
      showFooter: true,
      showPageNumbers: true,
      hideTimestamp: false,
      safeFooterLabel: 'Euparjan Betul KMS 2026-27',
      footerMargin: 10,
    });
  });

  it('applies valid positive marginMm and falls back to 8 for invalid values', () => {
    assert.equal(resolvePdfExportOptions({ marginMm: 16 }).marginX, 16);
    assert.equal(resolvePdfExportOptions({ marginMm: 16 }).topMargin, 16);
    assert.equal(resolvePdfExportOptions({ marginMm: '12' }).marginX, 12);

    for (const invalid of [0, -4, NaN, Infinity, -Infinity, null, '', true, false, 'abc']) {
      const resolved = resolvePdfExportOptions({ marginMm: invalid });
      assert.equal(resolved.marginX, 8, `Expected fallback 8 for ${String(invalid)}`);
      assert.equal(resolved.topMargin, 8);
    }
  });

  it('sets footerMargin to marginX when showFooter is false and keeps 10 when true', () => {
    assert.equal(resolvePdfExportOptions({ showFooter: false }).footerMargin, 8);
    assert.equal(resolvePdfExportOptions({ marginMm: 14, showFooter: false }).footerMargin, 14);
    assert.equal(resolvePdfExportOptions({ marginMm: 14, showFooter: true }).footerMargin, 10);
  });

  it('strips non-ASCII characters from footerLabel while preserving explicit empty label', () => {
    assert.equal(
      resolvePdfExportOptions({ footerLabel: 'Collector Office बैतूल' }).safeFooterLabel,
      'Collector Office'
    );
    assert.equal(
      resolvePdfExportOptions({ footerLabel: 'केवल हिंदी' }).safeFooterLabel,
      ''
    );
    assert.equal(resolvePdfExportOptions({ footerLabel: '' }).safeFooterLabel, '');
    assert.equal(
      resolvePdfExportOptions({ footerLabel: null }).safeFooterLabel,
      'Euparjan Betul KMS 2026-27'
    );
  });

  it('resolves skipDefaultHeader, showPageNumbers, and hideTimestamp booleans', () => {
    const resolved = resolvePdfExportOptions({
      skipDefaultHeader: true,
      showPageNumbers: false,
      hideTimestamp: true,
      orientation: 'portrait',
      captureWidth: 960,
      largerText: true,
    });
    assert.equal(resolved.skipDefaultHeader, true);
    assert.equal(resolved.showPageNumbers, false);
    assert.equal(resolved.hideTimestamp, true);
    assert.equal(resolved.orientation, 'portrait');
    assert.equal(resolved.captureWidth, 960);
    assert.equal(resolved.largerText, true);
  });
});

describe('buildPdfFooterText', () => {
  it('builds default footer text matching legacy format', () => {
    assert.equal(
      buildPdfFooterText({
        safeFooterLabel: 'Euparjan Betul KMS 2026-27',
        hideTimestamp: false,
        showPageNumbers: true,
        timestampStr: '18/12/2026, 4:30:00 pm',
        pageNumber: 2,
        pageCount: 5,
      }),
      'Euparjan Betul KMS 2026-27  |  Generated: 18/12/2026, 4:30:00 pm  |  Page 2 of 5'
    );
  });

  it('omits empty/disabled segments without leaving dangling separators', () => {
    assert.equal(
      buildPdfFooterText({
        safeFooterLabel: 'Euparjan Betul KMS 2026-27',
        hideTimestamp: true,
        showPageNumbers: true,
        timestampStr: '18/12/2026, 4:30:00 pm',
        pageNumber: 1,
        pageCount: 3,
      }),
      'Euparjan Betul KMS 2026-27  |  Page 1 of 3'
    );

    assert.equal(
      buildPdfFooterText({
        safeFooterLabel: '',
        hideTimestamp: true,
        showPageNumbers: true,
        timestampStr: '18/12/2026, 4:30:00 pm',
        pageNumber: 1,
        pageCount: 3,
      }),
      'Page 1 of 3'
    );

    assert.equal(
      buildPdfFooterText({
        safeFooterLabel: 'Custom Footer',
        hideTimestamp: false,
        showPageNumbers: false,
        timestampStr: '18/12/2026, 4:30:00 pm',
        pageNumber: 1,
        pageCount: 3,
      }),
      'Custom Footer  |  Generated: 18/12/2026, 4:30:00 pm'
    );

    assert.equal(
      buildPdfFooterText({
        safeFooterLabel: '',
        hideTimestamp: true,
        showPageNumbers: false,
        timestampStr: '18/12/2026, 4:30:00 pm',
        pageNumber: 1,
        pageCount: 3,
      }),
      ''
    );
  });
});
