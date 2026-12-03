import React, { useState, useMemo } from 'react';
import {
  Phone,
  MessageCircle,
  Search,
  MapPin,
  Copy,
  Check,
  Download,
  LayoutGrid,
  Table as TableIcon,
  ShieldCheck,
  Building2,
} from 'lucide-react';
import { STAFF_DIRECTORY, SPECIAL_SURVEYORS } from '../../constants/staffDirectory';

function PhoneActions({ mobile, name, contextLabel }) {
  const [copied, setCopied] = useState(false);

  if (!mobile) return <span className="text-xs text-slate-300">—</span>;

  const handleCopy = (e) => {
    e.stopPropagation();
    navigator.clipboard.writeText(mobile);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleWhatsApp = (e) => {
    e.stopPropagation();
    const message = encodeURIComponent(`नमस्ते ${name} जी,\n${contextLabel}\nके संबंध में जानकारी चाहिए।`);
    window.open(`https://wa.me/91${mobile}?text=${message}`, '_blank');
  };

  return (
    <div className="inline-flex items-center gap-1">
      <button
        onClick={handleCopy}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900 font-mono text-sm font-bold tracking-wide transition-colors"
        title="Copy mobile number"
      >
        <span>{mobile}</span>
        {copied ? (
          <Check className="w-3 h-3 text-emerald-600" />
        ) : (
          <Copy className="w-3 h-3 text-slate-400" />
        )}
      </button>
      <a
        href={`tel:+91${mobile}`}
        className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
        title={`Call ${mobile}`}
      >
        <Phone className="w-3.5 h-3.5" />
      </a>
      <button
        onClick={handleWhatsApp}
        className="p-1 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors"
        title="Message on WhatsApp"
      >
        <MessageCircle className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

function ContactLine({ role, badgeClass, name, mobile, centerName }) {
  return (
    <div className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
      <div className="min-w-0 flex items-center gap-2">
        <span className={`inline-block w-20 shrink-0 text-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${badgeClass}`}>
          {role}
        </span>
        <span className="text-xs font-semibold text-slate-800 truncate" title={name}>
          {name}
        </span>
      </div>
      <div className="shrink-0">
        <PhoneActions mobile={mobile} name={name} contextLabel={`उपार्जन केंद्र: ${centerName}`} />
      </div>
    </div>
  );
}

const StaffDirectory = () => {
  const [search, setSearch] = useState('');
  const [tehsilFilter, setTehsilFilter] = useState('All');
  const [surveyorFilter, setSurveyorFilter] = useState('all');
  const [viewMode, setViewMode] = useState('table');

  const tehsils = useMemo(() => {
    const uniqueTehsils = [...new Set(STAFF_DIRECTORY.map((s) => s.tehsil))].sort();
    return ['All', ...uniqueTehsils];
  }, []);

  const filteredData = useMemo(() => {
    const q = search.trim().toLowerCase();
    return STAFF_DIRECTORY.filter((item) => {
      const matchesSearch =
        !q ||
        item.center_name.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.pc_id.includes(q) ||
        item.manager.toLowerCase().includes(q) ||
        item.operator.toLowerCase().includes(q) ||
        item.manager_mobile.includes(q) ||
        item.operator_mobile.includes(q) ||
        (item.society_surveyor || '').toLowerCase().includes(q) ||
        (item.society_surveyor_mobile || '').includes(q) ||
        (item.godown_surveyor || '').toLowerCase().includes(q) ||
        (item.godown_surveyor_mobile || '').includes(q);

      const matchesTehsil = tehsilFilter === 'All' || item.tehsil === tehsilFilter;
      const matchesSurveyor =
        surveyorFilter === 'all' ||
        (surveyorFilter === 'with_surveyor' && Boolean(item.society_surveyor || item.godown_surveyor));

      return matchesSearch && matchesTehsil && matchesSurveyor;
    }).sort((a, b) => a.pc_id.localeCompare(b.pc_id));
  }, [search, tehsilFilter, surveyorFilter]);

  const filteredSpecial = useMemo(() => {
    const q = search.trim().toLowerCase();
    return SPECIAL_SURVEYORS.filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.place.toLowerCase().includes(q) ||
        s.mobile.includes(q) ||
        s.category.toLowerCase().includes(q)
    );
  }, [search]);

  const surveyorAssignedCount = useMemo(
    () => STAFF_DIRECTORY.filter((c) => c.society_surveyor || c.godown_surveyor).length,
    []
  );

  const handleExportCsv = () => {
    const headers = [
      'PC_ID',
      'Tehsil',
      'Center_Name',
      'Location',
      'Manager',
      'Manager_Mobile',
      'Operator',
      'Operator_Mobile',
      'Society_Surveyor',
      'Society_Surveyor_Mobile',
      'Godown_Surveyor',
      'Godown_Surveyor_Mobile',
    ];
    const escape = (v) => `"${String(v || '').replace(/"/g, '""')}"`;
    const rows = filteredData.map((r) =>
      [
        r.pc_id,
        r.tehsil,
        r.center_name,
        r.location,
        r.manager,
        r.manager_mobile,
        r.operator,
        r.operator_mobile,
        r.society_surveyor,
        r.society_surveyor_mobile,
        r.godown_surveyor,
        r.godown_surveyor_mobile,
      ]
        .map(escape)
        .join(',')
    );
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KMS_2026_27_Staff_Directory_Betul.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-5 bg-slate-50/70 min-h-screen space-y-5">
      {/* Enterprise Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-navy-900 via-navy-800 to-slate-900 text-white rounded-xl px-5 py-4 shadow-md">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-white/10 border border-white/15">
              <Building2 className="w-4 h-4 text-amber-300" />
            </div>
            <h1 className="text-lg font-bold text-white tracking-tight font-family-devanagari">
              संपर्क निर्देशिका — Staff Contact Directory
            </h1>
            <span className="px-2 py-0.5 text-[10px] font-semibold bg-amber-400/15 text-amber-300 border border-amber-400/30 rounded-md">
              KMS 2026-27
            </span>
          </div>
          <p className="text-xs text-slate-300 mt-1">
            Betul District • Society Managers, Data Entry Operators &amp; Quality Surveyors ({STAFF_DIRECTORY.length} Centers)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/15 bg-white/10 p-0.5">
            <button
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                viewMode === 'table'
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-200 hover:text-white'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
              Table
            </button>
            <button
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                viewMode === 'cards'
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-200 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Cards
            </button>
          </div>
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-bold transition-colors shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Compact KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 border-t-2 border-t-navy-800 rounded-xl px-4 py-3 shadow-xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Procurement Centers</div>
          <div className="text-xl font-bold text-navy-900 mt-0.5 tabular-nums">{STAFF_DIRECTORY.length}</div>
        </div>
        <div className="bg-white border border-slate-200 border-t-2 border-t-blue-600 rounded-xl px-4 py-3 shadow-xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Matching Filter</div>
          <div className="text-xl font-bold text-blue-700 mt-0.5 tabular-nums">{filteredData.length}</div>
        </div>
        <div className="bg-white border border-slate-200 border-t-2 border-t-emerald-600 rounded-xl px-4 py-3 shadow-xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Surveyor Mapped</div>
          <div className="text-xl font-bold text-emerald-700 mt-0.5 tabular-nums">{surveyorAssignedCount}</div>
        </div>
        <div className="bg-white border border-slate-200 border-t-2 border-t-amber-500 rounded-xl px-4 py-3 shadow-xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Deposit &amp; Field Surveyors</div>
          <div className="text-xl font-bold text-amber-700 mt-0.5 tabular-nums">{SPECIAL_SURVEYORS.length}</div>
        </div>
      </div>

      {/* Unified Filter Bar */}
      <div className="bg-white px-4 py-3 rounded-xl border border-slate-200 flex flex-col md:flex-row gap-3 items-center">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Search by PC ID, center, location, manager, operator, surveyor or mobile..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:ring-2 focus:ring-navy-500/20 focus:border-navy-600 outline-none bg-slate-50/50"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2 w-full md:w-auto">
          <select
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 focus:border-navy-600 outline-none bg-slate-50/50 font-medium text-slate-700"
            value={tehsilFilter}
            onChange={(e) => setTehsilFilter(e.target.value)}
          >
            {tehsils.map((t) => (
              <option key={t} value={t}>
                {t === 'All' ? 'All Tehsils' : t}
              </option>
            ))}
          </select>
          <select
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 focus:border-navy-600 outline-none bg-slate-50/50 font-medium text-slate-700"
            value={surveyorFilter}
            onChange={(e) => setSurveyorFilter(e.target.value)}
          >
            <option value="all">All Centers</option>
            <option value="with_surveyor">Surveyors Assigned (14)</option>
          </select>
        </div>
      </div>

      {/* Primary Directory View */}
      {filteredData.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl py-14 text-center text-slate-400">
          <Search className="w-10 h-10 mx-auto mb-2 opacity-30" />
          <p className="text-sm font-semibold text-slate-600">No matching contacts found</p>
          <button
            onClick={() => {
              setSearch('');
              setTehsilFilter('All');
              setSurveyorFilter('all');
            }}
            className="mt-2 text-xs text-navy-700 font-semibold hover:underline"
          >
            Reset filters
          </button>
        </div>
      ) : viewMode === 'table' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-navy-900 text-white text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-3 px-4 w-28">PC ID / Tehsil</th>
                  <th className="py-3 px-4">Procurement Center &amp; Location</th>
                  <th className="py-3 px-4">Society Manager</th>
                  <th className="py-3 px-4">Operator</th>
                  <th className="py-3 px-4">Quality Surveyors (समिति / गोदाम)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredData.map((c) => (
                  <tr key={c.pc_id} className="even:bg-slate-50/60 hover:bg-blue-50/40 transition-colors align-top">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-block px-2 py-0.5 rounded bg-navy-50 text-navy-900 border border-navy-200 font-mono font-bold">
                        {c.pc_id}
                      </span>
                      <div className="mt-1">
                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600">
                          {c.tehsil}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <div className="font-semibold text-slate-900 font-family-devanagari leading-snug">
                        {c.center_name}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1 font-family-devanagari">
                        <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>{c.location}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-800 mb-1">{c.manager}</div>
                      <PhoneActions mobile={c.manager_mobile} name={c.manager} contextLabel={`उपार्जन केंद्र: ${c.center_name}`} />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-800 mb-1">{c.operator}</div>
                      <PhoneActions mobile={c.operator_mobile} name={c.operator} contextLabel={`उपार्जन केंद्र: ${c.center_name}`} />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {c.society_surveyor || c.godown_surveyor ? (
                        <div className="space-y-1.5">
                          {c.society_surveyor && (
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-[11px] text-slate-700 font-family-devanagari">
                                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 py-0.2 rounded mr-1.5">
                                  समिति
                                </span>
                                {c.society_surveyor}
                              </span>
                              <PhoneActions mobile={c.society_surveyor_mobile} name={c.society_surveyor} contextLabel={`उपार्जन केंद्र: ${c.center_name}`} />
                            </div>
                          )}
                          {c.godown_surveyor && (
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-[11px] text-slate-700 font-family-devanagari">
                                <span className="text-[10px] font-semibold text-sky-700 bg-sky-50 border border-sky-200 px-1 py-0.2 rounded mr-1.5">
                                  गोदाम
                                </span>
                                {c.godown_surveyor}
                              </span>
                              <PhoneActions mobile={c.godown_surveyor_mobile} name={c.godown_surveyor} contextLabel={`उपार्जन केंद्र: ${c.center_name}`} />
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Not assigned</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4">
          {filteredData.map((center) => (
            <div
              key={center.pc_id}
              className="bg-white rounded-xl border border-slate-200 border-t-2 border-t-navy-800 shadow-xs hover:shadow-md transition-shadow flex flex-col overflow-hidden"
            >
              <div className="px-4 py-3 bg-navy-900/[0.03] border-b border-slate-200">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 bg-navy-900 text-white text-[10px] font-mono font-bold rounded">
                      {center.pc_id}
                    </span>
                    <span className="px-2 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold rounded">
                      {center.tehsil}
                    </span>
                  </div>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                      center.center_name + ' ' + (center.location || center.tehsil) + ' Betul'
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1 rounded-md text-slate-400 hover:text-navy-700 hover:bg-white border border-transparent hover:border-slate-200 transition-colors"
                    title="View on Google Maps"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                  </a>
                </div>
                <h3 className="text-xs font-bold text-slate-900 leading-snug font-family-devanagari">
                  {center.center_name}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate font-family-devanagari" title={center.location}>
                  {center.location}
                </p>
              </div>

              <div className="px-4 py-3 divide-y divide-slate-100">
                <ContactLine
                  role="Manager"
                  badgeClass="bg-indigo-50 text-indigo-700 border-indigo-200"
                  name={center.manager}
                  mobile={center.manager_mobile}
                  centerName={center.center_name}
                />
                <ContactLine
                  role="Operator"
                  badgeClass="bg-amber-50 text-amber-700 border-amber-200"
                  name={center.operator}
                  mobile={center.operator_mobile}
                  centerName={center.center_name}
                />
                {center.society_surveyor && (
                  <ContactLine
                    role="Soc. Surv"
                    badgeClass="bg-emerald-50 text-emerald-700 border-emerald-200"
                    name={center.society_surveyor}
                    mobile={center.society_surveyor_mobile}
                    centerName={center.center_name}
                  />
                )}
                {center.godown_surveyor && (
                  <ContactLine
                    role="Gdn. Surv"
                    badgeClass="bg-sky-50 text-sky-700 border-sky-200"
                    name={center.godown_surveyor}
                    mobile={center.godown_surveyor_mobile}
                    centerName={center.center_name}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Special & Field Surveyors Table */}
      {filteredSpecial.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="px-5 py-3 bg-navy-900 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-300" />
              <h2 className="text-sm font-bold font-family-devanagari">
                परिवहन धान जमा एवं मैदानी जांच सर्वेयर — R.B. Associate Agency
              </h2>
            </div>
            <span className="text-[11px] font-medium text-slate-300">Order dt. 01-12-2026</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Surveyor Name</th>
                  <th className="py-2.5 px-4">Assigned Godown / Jurisdiction</th>
                  <th className="py-2.5 px-4 text-right">Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredSpecial.map((s) => (
                  <tr key={s.id} className="even:bg-slate-50/60 hover:bg-blue-50/40 transition-colors">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold border font-family-devanagari ${
                          s.id.startsWith('fl')
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-sky-50 text-sky-700 border-sky-200'
                        }`}
                      >
                        {s.category}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 font-family-devanagari whitespace-nowrap">
                      {s.name}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 font-family-devanagari">{s.place}</td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <PhoneActions mobile={s.mobile} name={s.name} contextLabel={s.place} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default StaffDirectory;
