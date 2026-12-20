import React, { useMemo, useState } from 'react';
import { X, IndianRupee, ArrowUpDown, Search, ExternalLink } from 'lucide-react';

const toNum = (v) => parseFloat(String(v ?? '').replace(/,/g, '').trim()) || 0;

function parseCenterPaymentRows(dpReport, centers = []) {
  const rows = Array.isArray(dpReport?.rows) ? dpReport.rows : [];
  if (rows.length < 3) return [];

  let pIdx = -1;
  let nIdx = -1;
  let paidIdx = -1;
  let procIdx = -1;
  let farmersIdx = -1;
  let hdrIdx = -1;

  for (let i = 0; i < Math.min(rows.length, 8); i++) {
    const r = rows[i];
    if (!Array.isArray(r)) continue;
    const pi = r.findIndex((c) => /खरीदी गई मात्रा के विरुद्ध.*देय राशि/i.test(String(c || '')));
    const ni = r.findIndex((c) => /ऋण वसूली के पश्चात.*देय राशि/i.test(String(c || '')));
    const pd = r.findIndex((c) => /भुगतान की गई राशि.*ऋण वसूली सहित/i.test(String(c || '')));
    const pr = r.findIndex((c) => /कुल खरीदी की मात्रा/i.test(String(c || '')));
    const fm = r.findIndex((c) => /किसानो की संख्या/i.test(String(c || '')));
    if (pi !== -1 || pd !== -1) {
      pIdx = pi !== -1 ? pi : 6;
      nIdx = ni !== -1 ? ni : 7;
      paidIdx = pd !== -1 ? pd : 8;
      procIdx = pr !== -1 ? pr : 5;
      farmersIdx = fm !== -1 ? fm : 2;
      hdrIdx = i;
      break;
    }
  }
  if (hdrIdx === -1) return [];

  const acByPc = new Map();
  for (const c of centers || []) {
    if (c?.pcId) acByPc.set(String(c.pcId).trim(), Number(c.acceptedMT) || 0);
  }

  const out = [];
  for (let i = hdrIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r)) continue;
    const label = String(r[1] || r[0] || '').trim();
    if (/^(योग|कुल|कुल योग|total|grand total)$/i.test(label)) continue;
    const pcMatch = r.join(' ').match(/\b(5\d{7})\b/);
    if (!pcMatch) continue;
    const pcId = pcMatch[1];

    const payableRs = toNum(r[pIdx]);
    const netPayableRs = toNum(r[nIdx]);
    const paidRs = toNum(r[paidIdx]);
    const payableCr = payableRs / 1e7;
    const netPayableCr = netPayableRs / 1e7;
    const paidCr = paidRs / 1e7;
    const pendingCr = Math.max(0, payableCr - paidCr);
    const paidPct = payableCr > 0 ? (paidCr / payableCr) * 100 : 0;
    const acceptedMT = acByPc.get(pcId) || 0;
    const acNoteCr = (acceptedMT * 24410) / 1e7;

    out.push({
      pcId,
      name: label,
      farmers: Math.round(toNum(r[farmersIdx])),
      procQtl: toNum(r[procIdx]),
      payableCr,
      netPayableCr,
      paidCr,
      pendingCr,
      paidPct,
      acNoteCr,
    });
  }
  return out;
}

export function PaymentDrilldownModal({
  open,
  onClose,
  dailyPurchaseReport,
  paymentKpi,
  centers = [],
  onOpenLevelReport,
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState({ key: 'pendingCr', dir: 'desc' });

  const allRows = useMemo(
    () => parseCenterPaymentRows(dailyPurchaseReport, centers),
    [dailyPurchaseReport, centers]
  );

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? allRows.filter((r) => r.pcId.includes(q) || r.name.toLowerCase().includes(q))
      : allRows;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const av = a[sort.key];
      const bv = b[sort.key];
      if (typeof av === 'string') return av.localeCompare(bv) * dir;
      return ((Number(av) || 0) - (Number(bv) || 0)) * dir;
    });
  }, [allRows, query, sort]);

  const totals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => ({
        farmers: acc.farmers + r.farmers,
        procQtl: acc.procQtl + r.procQtl,
        payableCr: acc.payableCr + r.payableCr,
        netPayableCr: acc.netPayableCr + r.netPayableCr,
        paidCr: acc.paidCr + r.paidCr,
        pendingCr: acc.pendingCr + r.pendingCr,
        acNoteCr: acc.acNoteCr + r.acNoteCr,
      }),
      { farmers: 0, procQtl: 0, payableCr: 0, netPayableCr: 0, paidCr: 0, pendingCr: 0, acNoteCr: 0 }
    );
  }, [filteredRows]);

  if (!open) return null;

  const toggleSort = (key) => {
    setSort((prev) => ({ key, dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc' }));
  };

  const overallPaidPct = totals.payableCr > 0 ? (totals.paidCr / totals.payableCr) * 100 : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Center-wise Payment Breakdown"
    >
      <div
        className="w-full max-w-6xl max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-900 to-teal-800 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <IndianRupee className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold font-family-devanagari truncate">
                केंद्रवार भुगतान विवरण (करोड़ ₹ में) — Payment Drill-Down
              </h3>
              <p className="text-[11px] text-emerald-100">
                Source: Daily Purchase (`धान सादा`) • AC Note Est. = Accepted MT × ₹24,410 / 10⁷
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onOpenLevelReport?.();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold transition-colors"
            >
              <span>Level Report</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close payment drill-down"
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/25 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              Payable: <strong className="text-navy-900">₹{(paymentKpi?.payableCr ?? totals.payableCr).toFixed(2)} Cr</strong>
            </span>
            <span>
              Net Payable: <strong className="text-slate-800">₹{(paymentKpi?.netPayableCr ?? totals.netPayableCr).toFixed(2)} Cr</strong>
            </span>
            <span>
              Paid: <strong className="text-emerald-700">₹{(paymentKpi?.paidCr ?? totals.paidCr).toFixed(2)} Cr</strong>
              {' '}({(paymentKpi?.paidPct ?? overallPaidPct).toFixed(1)}%)
            </span>
            <span>
              Pending: <strong className="text-rose-700">₹{(paymentKpi?.pendingCr ?? totals.pendingCr).toFixed(2)} Cr</strong>
            </span>
            <span>
              AC Note Est.: <strong className="text-indigo-700">₹{totals.acNoteCr.toFixed(2)} Cr</strong>
            </span>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search PC ID or center..."
              className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 w-52"
            />
          </div>
        </div>

        {/* Table */}
        <div className="overflow-auto flex-1">
          <table className="data-table w-full text-xs">
            <thead className="sticky top-0 z-10 bg-white">
              <tr>
                <th className="text-left">PC ID / Center</th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('farmers')}>
                  Farmers <ArrowUpDown className="inline w-3 h-3 ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('payableCr')}>
                  Payable (Cr) <ArrowUpDown className="inline w-3 h-3 ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('netPayableCr')}>
                  Net Payable (Cr) <ArrowUpDown className="inline w-3 h-3 ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('acNoteCr')}>
                  AC Note Est. (Cr) <ArrowUpDown className="inline w-3 h-3 ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('paidCr')}>
                  Paid (Cr) <ArrowUpDown className="inline w-3 h-3 ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('pendingCr')}>
                  Pending (Cr) <ArrowUpDown className="inline w-3 h-3 ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('paidPct')}>
                  Paid % <ArrowUpDown className="inline w-3 h-3 ml-0.5 opacity-60" />
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {filteredRows.map((r) => (
                <tr key={r.pcId} className="hover:bg-emerald-50/30">
                  <td>
                    <div className="font-mono font-bold text-navy-900">{r.pcId}</div>
                    <div className="text-[11px] text-slate-600 font-family-devanagari max-w-[300px] truncate" title={r.name}>
                      {r.name}
                    </div>
                  </td>
                  <td className="text-right">{r.farmers.toLocaleString('en-IN')}</td>
                  <td className="text-right font-semibold">₹{r.payableCr.toFixed(2)}</td>
                  <td className="text-right text-slate-700">₹{r.netPayableCr.toFixed(2)}</td>
                  <td className="text-right font-semibold text-indigo-700">₹{r.acNoteCr.toFixed(2)}</td>
                  <td className="text-right font-bold text-emerald-700">₹{r.paidCr.toFixed(2)}</td>
                  <td className={`text-right font-bold ${r.pendingCr > 0 ? 'text-rose-700' : 'text-slate-400'}`}>
                    ₹{r.pendingCr.toFixed(2)}
                  </td>
                  <td className="text-right">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      r.paidPct >= 50
                        ? 'bg-emerald-100 text-emerald-800'
                        : r.paidPct > 0
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                    }`}>
                      {r.paidPct.toFixed(1)}%
                    </span>
                  </td>
                </tr>
              ))}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center text-slate-500 py-8">
                    No center-wise payment rows available. Run KMS scraper to refresh Daily Purchase data.
                  </td>
                </tr>
              )}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot className="bg-slate-100/95 border-t-2 border-navy-200 font-bold text-navy-900 tabular-nums">
                <tr>
                  <td className="font-extrabold font-family-devanagari">
                    कुल योग / Grand Total ({filteredRows.length} केंद्र)
                  </td>
                  <td className="text-right">{totals.farmers.toLocaleString('en-IN')}</td>
                  <td className="text-right">₹{totals.payableCr.toFixed(2)}</td>
                  <td className="text-right">₹{totals.netPayableCr.toFixed(2)}</td>
                  <td className="text-right text-indigo-800">₹{totals.acNoteCr.toFixed(2)}</td>
                  <td className="text-right text-emerald-800">₹{totals.paidCr.toFixed(2)}</td>
                  <td className="text-right text-rose-800">₹{totals.pendingCr.toFixed(2)}</td>
                  <td className="text-right font-extrabold">{overallPaidPct.toFixed(1)}%</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
