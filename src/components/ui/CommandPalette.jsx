import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Search, X, Building2, ArrowRight, LayoutDashboard, Warehouse } from 'lucide-react';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';

const MODULES = [
  { id: 'dashboard', label: 'Summary Dashboard', labelHi: 'मुख्य डैशबोर्ड', hint: 'KPIs, Target Pace & Bottlenecks' },
  { id: 'procurement', label: 'Procurement Overview', labelHi: 'खरीदी अवलोकन', hint: 'Daily & Center-wise Procurement' },
  { id: 'slot', label: 'Slot Booking Reports', labelHi: 'स्लॉट रिपोर्ट्स', hint: 'Validity, Leakage & Reconciliation' },
  { id: 'mappingreport', label: 'Level Reports', labelHi: 'केंद्र स्तरीय रिपोर्ट', hint: 'Godown / Society / Mandi Summary' },
  { id: 'pendingac', label: 'Pending AC Note', labelHi: 'स्वीकृति पत्रक', hint: 'Pending Acceptance Note (TC/HC - AC)' },
  { id: 'gunny', label: 'Gunny Bag Stock', labelHi: 'वारदाना / बारदाना', hint: 'Bales Stock, Days Left & WhatsApp Alerts' },
  { id: 'transportmapping', label: 'Transport Mapping', labelHi: 'परिवहन मेपिंग', hint: 'Society-to-Godown Tagging & Distance' },
  { id: 'messenger', label: 'Messenger', labelHi: 'मैसेंजर', hint: 'WhatsApp Transport & AC Note Alerts' },
  { id: 'printstudio', label: 'Print Studio', labelHi: 'प्रिंट स्टूडियो', hint: 'A4 Report Formatter & PDF' },
  { id: 'directory', label: 'Staff Directory', labelHi: 'संपर्क निर्देशिका', hint: 'Society Managers & Operators' },
];

export function CommandPalette({ isOpen, onClose, onNavigate, onSelectCenter }) {
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => inputRef.current?.focus(), 30);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  const centers = useMemo(() => {
    return Object.entries(CENTER_CATEGORIES).map(([pcId, info]) => ({
      pcId,
      name: info.name,
      category: info.category,
      godown: info.godown || '',
    }));
  }, []);

  const filteredModules = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return MODULES;
    return MODULES.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        m.labelHi.toLowerCase().includes(q) ||
        m.hint.toLowerCase().includes(q)
    );
  }, [query]);

  const filteredCenters = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = !q
      ? centers.slice(0, 6)
      : centers.filter(
          (c) =>
            c.pcId.includes(q) ||
            c.name.toLowerCase().includes(q) ||
            c.godown.toLowerCase().includes(q) ||
            c.category.toLowerCase().includes(q)
        );
    return list.slice(0, 8);
  }, [query, centers]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-navy-950/50 backdrop-blur-sm flex items-start justify-center pt-20 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-gray-100">
          <Search className="w-5 h-5 text-navy-500 flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter') {
                if (filteredCenters.length > 0 && (filteredModules.length === 0 || /^\d/.test(query.trim()))) {
                  onSelectCenter?.(filteredCenters[0].pcId);
                  onClose();
                } else if (filteredModules.length > 0) {
                  onNavigate(filteredModules[0].id);
                  onClose();
                } else if (filteredCenters.length > 0) {
                  onSelectCenter?.(filteredCenters[0].pcId);
                  onClose();
                }
              }
            }}
            placeholder="Search modules, PC ID (e.g. 59431057), society, or godown..."
            className="flex-1 text-sm text-navy-900 placeholder-gray-400 focus:outline-none"
          />
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-3 space-y-4">
          {filteredModules.length > 0 && (
            <div>
              <div className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Modules
              </div>
              <div className="space-y-1">
                {filteredModules.map((mod) => (
                  <button
                    key={mod.id}
                    onClick={() => {
                      onNavigate(mod.id);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-navy-50 text-left transition-colors group"
                  >
                    <div className="flex items-center gap-3">
                      <LayoutDashboard className="w-4 h-4 text-navy-500" />
                      <div>
                        <div className="text-sm font-semibold text-navy-900">
                          {mod.label}{' '}
                          <span className="text-xs font-normal text-gray-500 font-family-devanagari">
                            ({mod.labelHi})
                          </span>
                        </div>
                        <div className="text-xs text-gray-400">{mod.hint}</div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-gray-300 group-hover:text-navy-600" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {filteredCenters.length > 0 && (
            <div>
              <div className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                KMS 2026-27 Centers ({centers.length})
              </div>
              <div className="space-y-1">
                {filteredCenters.map((c) => (
                  <button
                    key={c.pcId}
                    onClick={() => {
                      onSelectCenter?.(c.pcId);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-amber-50/70 text-left transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {c.category === 'godown' ? (
                        <Warehouse className="w-4 h-4 text-amber-600 flex-shrink-0" />
                      ) : (
                        <Building2 className="w-4 h-4 text-blue-600 flex-shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-navy-900 truncate font-family-devanagari">
                          <span className="font-mono text-navy-600 mr-1.5">{c.pcId}</span>
                          {c.name}
                        </div>
                        {c.godown && (
                          <div className="text-[11px] text-gray-500 truncate font-family-devanagari">
                            Godown: {c.godown}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 flex-shrink-0 ml-2">
                      {c.category}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {filteredModules.length === 0 && filteredCenters.length === 0 && (
            <div className="py-8 text-center text-sm text-gray-400">
              No matching modules or centers for "{query}"
            </div>
          )}
        </div>

        <div className="px-4 py-2 bg-gray-50 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-400">
          <span>Tip: Press Ctrl+K anytime to open quick search</span>
          <span>ESC to close</span>
        </div>
      </div>
    </div>
  );
}
