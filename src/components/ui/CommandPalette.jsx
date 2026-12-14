import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Search, X, Building2, Warehouse } from 'lucide-react';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';

export function CommandPalette({ isOpen, onClose, onSelectCenter }) {
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);
  const { registry, getProfile } = useCenterRegistry();

  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => inputRef.current?.focus(), 30);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  const centers = useMemo(() => {
    const allIds = new Set([
      ...Object.keys(CENTER_CATEGORIES).filter((id) => !id.startsWith('PROV-')),
      ...Object.keys(registry?.centres || {}),
    ]);
    return Array.from(allIds).map((pcId) => {
      const profile = getProfile(pcId);
      const info = CENTER_CATEGORIES[pcId] || {};
      return {
        pcId,
        name: (profile.name !== pcId ? profile.name : '') || info.name || pcId,
        category: profile.category || info.category || 'society',
        godown: profile.godown || info.godown || '',
      };
    });
  }, [registry, getProfile]);

  const filteredCenters = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return centers;
    return centers.filter(
      (c) =>
        c.pcId.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.godown.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
    );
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
              if (e.key === 'Enter' && filteredCenters.length > 0) {
                onSelectCenter?.(filteredCenters[0].pcId);
                onClose();
              }
            }}
            placeholder="Search centers by PC ID (e.g. 59431057), society, godown, or type..."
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

        <div className="max-h-[28rem] overflow-y-auto p-3">
          {filteredCenters.length > 0 ? (
            <div>
              <div className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                KMS 2026-27 Centers ({filteredCenters.length} of {centers.length})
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
          ) : (
            <div className="py-8 text-center text-sm text-gray-400">
              No matching centers for &ldquo;{query}&rdquo;
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
