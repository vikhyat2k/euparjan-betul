import React, { useEffect, useMemo, useState } from 'react';
import { X, ArrowLeftRight, AlertTriangle, ShieldCheck, Ban, Warehouse } from 'lucide-react';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import {
  VALID_CENTER_CATEGORIES,
  getCategoryAtImmediatePriorDate,
  normalizeCategoryDateYmd,
} from '../../utils/centerCategoryRegistry.js';

const REASON_PRESETS = [
  {
    code: 'GODOWN_FULL',
    label: 'Godown Full — Storage capacity reached; shift to Society Level',
    defaultText: 'Godown storage capacity reached 100%; procurement operations shifted to society premises.',
  },
  {
    code: 'GODOWN_AVAILABLE',
    label: 'Godown Available — Stock lifted; shift to Godown Level',
    defaultText: 'Society stock lifted and nearby godown storage available; procurement shifted to godown level.',
  },
  {
    code: 'ADMIN_ORDER',
    label: 'Administrative Order (Collector / FSO / DCSO)',
    defaultText: 'Category reclassified as per District Administration / Food Department administrative order.',
  },
  {
    code: 'OTHER',
    label: 'Other Operational Reason',
    defaultText: '',
  },
];

const CATEGORY_LABELS = {
  society: 'समिति स्तरीय (Society)',
  godown: 'गोदाम स्तरीय (Godown)',
  mandi: 'मंडी स्तरीय (Mandi)',
};

function isLocalLoopbackBrowser() {
  if (typeof window === 'undefined') return false;
  const h = String(window.location.hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
}

export function CenterConversionModal({
  isOpen,
  center,
  registry,
  authConfigured = false,
  prefillNewCategory = '',
  prefillGodown = '',
  portalObservedType = null,
  onClose,
  onSubmit,
}) {
  const todayYmd = useMemo(() => normalizeCategoryDateYmd(new Date()), []);
  const [effectiveDate, setEffectiveDate] = useState(todayYmd);
  const [newCategory, setNewCategory] = useState('society');
  const [reasonCode, setReasonCode] = useState('GODOWN_FULL');
  const [reason, setReason] = useState(REASON_PRESETS[0].defaultText);
  const [relatedGodown, setRelatedGodown] = useState('');
  const [mappedRouteName, setMappedRouteName] = useState('');
  const [mappedRouteDistance, setMappedRouteDistance] = useState('');
  const [mappedRouteWeighbridge, setMappedRouteWeighbridge] = useState('');
  const [authorizedBy, setAuthorizedBy] = useState('');
  const [authorizationRef, setAuthorizationRef] = useState('');
  const [remarks, setRemarks] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [confirmSameDate, setConfirmSameDate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const knownGodownNames = useMemo(() => {
    const set = new Set();
    Object.values(CENTER_CATEGORIES).forEach((info) => {
      if (info.godown) set.add(info.godown);
      (info.mappedGodowns || []).forEach((mg) => {
        if (mg.name) set.add(mg.name);
      });
    });
    return Array.from(set).sort();
  }, []);

  const priorProfile = useMemo(() => {
    if (!center?.pcId) return { category: 'society', godown: '', mappedGodowns: [], history: [] };
    return getCategoryAtImmediatePriorDate(center.pcId, effectiveDate, registry, CENTER_CATEGORIES);
  }, [center?.pcId, effectiveDate, registry]);

  const existingSameDateCount = useMemo(() => {
    return (priorProfile.history || []).filter(
      (t) => t.status !== 'voided' && t.effectiveDate === effectiveDate
    ).length;
  }, [priorProfile.history, effectiveDate]);

  useEffect(() => {
    if (!isOpen || !center) return;
    const initDate = normalizeCategoryDateYmd(new Date());
    const initProfile = getCategoryAtImmediatePriorDate(center.pcId, initDate, registry, CENTER_CATEGORIES);
    const defaultTarget =
      prefillNewCategory && prefillNewCategory !== initProfile.category
        ? prefillNewCategory
        : initProfile.category === 'godown'
          ? 'society'
          : 'godown';
    const defaultPresetCode = defaultTarget === 'society' ? 'GODOWN_FULL' : 'GODOWN_AVAILABLE';
    const presetObj = REASON_PRESETS.find((r) => r.code === defaultPresetCode);

    setEffectiveDate(initDate);
    setNewCategory(defaultTarget);
    setReasonCode(defaultPresetCode);
    setReason(presetObj?.defaultText || '');
    setRelatedGodown(prefillGodown || initProfile.godown || '');
    setMappedRouteName('');
    setMappedRouteDistance('');
    setMappedRouteWeighbridge('');
    setAuthorizedBy('');
    setAuthorizationRef('');
    setRemarks('');
    setAdminPin('');
    setConfirmSameDate(false);
    setError('');
  }, [isOpen, center, registry, prefillNewCategory, prefillGodown]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !submitting) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, submitting, onClose]);

  if (!isOpen || !center) return null;

  const isSameCategory = priorProfile.category === newCategory;
  const needsSameDateAck = existingSameDateCount > 0 && !confirmSameDate;

  const handlePresetChange = (code) => {
    setReasonCode(code);
    const preset = REASON_PRESETS.find((r) => r.code === code);
    if (preset && preset.defaultText) {
      setReason(preset.defaultText);
    }
  };

  const isLocalNoPin = isLocalLoopbackBrowser();
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (isSameCategory) {
      setError(`Centre is already classified as "${newCategory}" on ${effectiveDate}. Select a different target category.`);
      return;
    }
    if (needsSameDateAck) {
      setError(`A conversion for ${center.pcId} is already recorded on ${effectiveDate}. Please acknowledge same-date override.`);
      return;
    }
    if (newCategory === 'godown' && !relatedGodown.trim()) {
      setError('Related godown name is required when converting to Godown Level.');
      return;
    }
    if (reason.trim().length < 3) {
      setError('Please enter a conversion reason (at least 3 characters).');
      return;
    }
    if (authorizedBy.trim().length < 2 || authorizationRef.trim().length < 1) {
      setError('Authorized Officer name and Order/Reference number are mandatory.');
      return;
    }
    if (!isLocalNoPin && !adminPin.trim()) {
      setError('Admin PIN / Security Token is required to authorize category conversion.');
      return;
    }

    const mappedGodowns =
      newCategory === 'society' && mappedRouteName.trim()
        ? [
            {
              godownId: '',
              name: mappedRouteName.trim(),
              distanceKm: Number(mappedRouteDistance) || 0,
              weighbridge: mappedRouteWeighbridge.trim(),
            },
          ]
        : [];

    setSubmitting(true);
    try {
      await onSubmit(
        {
          pcId: center.pcId,
          centerName: center.name,
          newCategory,
          effectiveDate,
          reasonCode,
          reason: reason.trim(),
          relatedGodown: relatedGodown.trim(),
          mappedGodowns,
          remarks: remarks.trim(),
          authorizedBy: authorizedBy.trim(),
          authorizationRef: authorizationRef.trim(),
          portalObservedType: portalObservedType || null,
        },
        adminPin.trim()
      );
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Conversion failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-navy-950/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={() => !submitting && onClose?.()}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-gradient-to-r from-navy-950 to-indigo-950 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold font-family-devanagari truncate">
                केंद्र श्रेणी परिवर्तन / Authorize Centre Category Conversion
              </h3>
              <p className="text-[11px] text-navy-200 font-mono truncate">
                {center.pcId} • {center.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => onClose?.()}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="text-slate-500 font-semibold">Active on {effectiveDate}:</span>{' '}
              <span className="font-bold text-navy-900 font-family-devanagari">
                {CATEGORY_LABELS[priorProfile.category] || priorProfile.category}
              </span>
              {priorProfile.godown && (
                <span className="text-slate-600 ml-2 font-family-devanagari">
                  ({priorProfile.godown})
                </span>
              )}
            </div>
            {portalObservedType && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 font-bold text-[10px] uppercase">
                Portal Observed: {portalObservedType}
              </span>
            )}
          </div>

          {!authConfigured && !isLocalNoPin && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <strong>Server authorization not configured:</strong> Set <code>ADMIN_PIN</code> in{' '}
                <code>scraper/.admin.env</code> or <code>SYNC_SECRET</code> in server environment before submitting.
              </div>
            </div>
          )}

          {existingSameDateCount > 0 && (
            <label className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmSameDate}
                onChange={(e) => setConfirmSameDate(e.target.checked)}
                className="mt-0.5 rounded border-amber-400"
              />
              <span>
                <strong>Same-Date Conversion Warning:</strong> {existingSameDateCount} active conversion(s) already exist for{' '}
                <span className="font-mono">{center.pcId}</span> on <span className="font-mono">{effectiveDate}</span>. Confirm appending an additional transition on this date.
              </span>
            </label>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                New Category / नवीन श्रेणी *
              </label>
              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
                {VALID_CENTER_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    disabled={cat === priorProfile.category}
                    onClick={() => {
                      setNewCategory(cat);
                      if (cat === 'society') handlePresetChange('GODOWN_FULL');
                      else if (cat === 'godown') handlePresetChange('GODOWN_AVAILABLE');
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold capitalize transition-all ${
                      newCategory === cat
                        ? 'bg-navy-900 text-white shadow-xs'
                        : cat === priorProfile.category
                          ? 'text-slate-300 cursor-not-allowed'
                          : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Effective Date / प्रभावी दिनांक *
              </label>
              <input
                type="date"
                required
                value={effectiveDate}
                onChange={(e) => {
                  setEffectiveDate(e.target.value);
                  setConfirmSameDate(false);
                }}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-navy-600 outline-none font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Reason Category / परिवर्तन का कारण *
              </label>
              <select
                value={reasonCode}
                onChange={(e) => handlePresetChange(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:border-navy-600 outline-none"
              >
                {REASON_PRESETS.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                <Warehouse className="w-3.5 h-3.5 text-slate-500" />
                Related Godown {newCategory === 'godown' ? '*' : '(Previous / Optional)'}
              </label>
              <input
                type="text"
                list="euparjan-known-godowns"
                value={relatedGodown}
                onChange={(e) => setRelatedGodown(e.target.value)}
                placeholder={newCategory === 'godown' ? 'Target Godown name...' : 'Previous godown (optional)...'}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-navy-600 outline-none font-family-devanagari"
              />
              <datalist id="euparjan-known-godowns">
                {knownGodownNames.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>
          </div>

          {newCategory === 'society' && (
            <div className="p-3 rounded-xl bg-blue-50/50 border border-blue-100 space-y-2">
              <div className="text-[11px] font-bold text-navy-900">
                Optional Society Dispatch Route (if tagging a new destination warehouse)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  list="euparjan-known-godowns"
                  value={mappedRouteName}
                  onChange={(e) => setMappedRouteName(e.target.value)}
                  placeholder="Destination Godown..."
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none font-family-devanagari"
                />
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={mappedRouteDistance}
                  onChange={(e) => setMappedRouteDistance(e.target.value)}
                  placeholder="Distance (km)"
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none"
                />
                <input
                  type="text"
                  value={mappedRouteWeighbridge}
                  onChange={(e) => setMappedRouteWeighbridge(e.target.value)}
                  placeholder="Weighbridge (optional)"
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none font-family-devanagari"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Detailed Reason / टिप्पणी विवरण *
            </label>
            <textarea
              rows={2}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain capacity / lifting / administrative reason..."
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-navy-600 outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Authorized By *
              </label>
              <input
                type="text"
                required
                value={authorizedBy}
                onChange={(e) => setAuthorizedBy(e.target.value)}
                placeholder="Officer Name / Designation"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-navy-600 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Order / Ref No. *
              </label>
              <input
                type="text"
                required
                value={authorizationRef}
                onChange={(e) => setAuthorizationRef(e.target.value)}
                placeholder="e.g. DM-BTL/KMS26/104"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-navy-600 outline-none font-mono"
              />
            </div>
            {isLocalNoPin ? (
              <div className="flex flex-col justify-end">
                <span className="inline-flex items-center gap-1.5 px-3 py-2 text-[11px] font-semibold rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Localhost — No PIN Required
                </span>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Admin PIN / Secret *
                </label>
                <input
                  type="password"
                  required
                  value={adminPin}
                  onChange={(e) => setAdminPin(e.target.value)}
                  placeholder="ADMIN_PIN or SYNC_SECRET"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-navy-600 outline-none font-mono"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Additional Remarks (Optional)
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Notes, transporter notice, or portal verification notes..."
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-navy-600 outline-none"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button
              type="button"
              disabled={submitting}
              onClick={() => onClose?.()}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || isSameCategory || needsSameDateAck}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-bold disabled:opacity-50 shadow-sm transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              {submitting ? 'Recording Conversion...' : 'Authorize & Record Conversion'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function VoidTransitionModal({ isOpen, transition, onClose, onSubmit }) {
  const [voidedBy, setVoidedBy] = useState('');
  const [voidReason, setVoidReason] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setVoidedBy('');
    setVoidReason('');
    setAdminPin('');
    setError('');
  }, [isOpen, transition?.id]);

  if (!isOpen || !transition) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (voidedBy.trim().length < 2 || voidReason.trim().length < 3 || !adminPin.trim()) {
      setError('Officer name, void reason (>= 3 chars), and Admin PIN are required.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(transition.id, { voidedBy: voidedBy.trim(), voidReason: voidReason.trim() }, adminPin.trim());
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Void action failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-navy-950/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => !submitting && onClose?.()}
    >
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 bg-rose-700 text-white flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Ban className="w-4 h-4" />
            <span>Void Category Conversion Record</span>
          </div>
          <button type="button" onClick={() => !submitting && onClose?.()} className="p-1 rounded hover:bg-white/15">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="font-mono font-bold text-navy-900">{transition.pcId}</div>
            <div className="font-semibold text-slate-800 capitalize">
              {transition.previousCategory} → {transition.newCategory} (w.e.f. {transition.effectiveDate})
            </div>
            <div className="text-slate-500 mt-0.5">
              Voiding keeps this audit entry visible as <code>voided</code> while restoring prior category resolution.
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Voided By *</label>
            <input
              type="text"
              required
              value={voidedBy}
              onChange={(e) => setVoidedBy(e.target.value)}
              placeholder="Officer Name"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-rose-500"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Void Reason *</label>
            <textarea
              rows={2}
              required
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Why is this entry being voided?"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-rose-500"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Admin PIN / Secret *</label>
            <input
              type="password"
              required
              value={adminPin}
              onChange={(e) => setAdminPin(e.target.value)}
              placeholder="ADMIN_PIN or SYNC_SECRET"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:border-rose-500 font-mono"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium">{error}</div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => onClose?.()}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              {submitting ? 'Voiding...' : 'Authorize & Void'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
