import React, { useState } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Truck,
  FileCheck,
  Upload,
  ChevronLeft,
  ChevronRight,
  Wheat,
  Printer,
  CalendarSearch,
  MessageCircle,
  Contact,
  Boxes,
  FileSpreadsheet,
} from 'lucide-react';


const NAV_ITEMS = [
  {
    id: 'dashboard',
    labelHindi: 'मुख्य डैशबोर्ड',
    labelEnglish: 'Dashboard',
    icon: LayoutDashboard,
  },
  {
    id: 'procurement',
    labelHindi: 'खरीदी अवलोकन',
    labelEnglish: 'Procurement Overview',
    icon: ShoppingCart,
  },
  {
    id: 'messenger',
    labelHindi: 'मैसेंजर',
    labelEnglish: 'Messenger',
    icon: MessageCircle,
  },
  {
    id: 'transportmapping',
    labelHindi: 'परिवहन मेपिंग',
    labelEnglish: 'Transport Mapping',
    icon: Truck,
  },
  {
    id: 'societytransport',
    labelHindi: 'परिवहन एवं परिवहनकर्ता',
    labelEnglish: 'Society Transport',
    icon: FileSpreadsheet,
  },
  {
    id: 'printstudio',
    labelHindi: 'प्रिंट स्टूडियो',
    labelEnglish: 'Print Studio',
    icon: Printer,
  },
  {
    id: 'slot',
    labelHindi: 'स्लॉट रिपोर्ट्स',
    labelEnglish: 'Slot Reports',
    icon: CalendarSearch,
  },
  {
    id: 'mappingreport',
    labelHindi: 'केंद्र स्तरीय रिपोर्ट',
    labelEnglish: 'Level Reports',
    icon: Package,
  },
  {
    id: 'pendingac',
    labelHindi: 'स्वीकृति पत्रक',
    labelEnglish: 'Pending AC Note',
    icon: FileCheck,
  },
  {
    id: 'gunny',
    labelHindi: 'वारदाना / बारदाना',
    labelEnglish: 'Gunny Bag Stock',
    icon: Boxes,
  },
  {
    id: 'directory',
    labelHindi: 'संपर्क निर्देशिका',
    labelEnglish: 'Staff Directory',
    icon: Contact,
  },
];


export function Sidebar({ activeModule, onNavigate, alertCounts = {} }) {
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const collapsed = !pinned && !hovered;

  return (
    <div
      className={`relative shrink-0 min-h-screen transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
        pinned ? 'w-64' : 'w-16'
      }`}
    >
      <aside
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className={`sidebar flex flex-col bg-gradient-to-b from-navy-950 via-navy-900 to-navy-950 text-white border-r border-white/10 min-h-screen overflow-hidden transition-[width,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          pinned
            ? 'w-64 relative'
            : `absolute inset-y-0 left-0 z-30 ${hovered ? 'w-64 shadow-2xl shadow-slate-900/35' : 'w-16'}`
        }`}
      >
        {/* Header */}
        <div className="flex items-center gap-3 px-3.5 py-5 border-b border-white/10">
          <div className="flex-shrink-0 w-9 h-9 rounded-xl bg-gradient-to-br from-wheat-400 to-wheat-600 shadow-md shadow-wheat-500/20 flex items-center justify-center">
            <Wheat className="w-5 h-5 text-white" />
          </div>
          <div
            className={`min-w-0 whitespace-nowrap transition-opacity duration-200 motion-reduce:transition-none ${
              collapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="text-xs font-bold text-white leading-tight font-family-devanagari truncate">
              उपार्जन डैशबोर्ड
            </div>
            <div className="text-xs text-navy-300 truncate">KMS 2026-27 • बैतूल</div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-2 py-4 space-y-1 overflow-y-auto overflow-x-hidden">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeModule === item.id;
            const count = alertCounts[item.id] || 0;

            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors duration-200 text-sm font-medium ${isActive
                    ? 'bg-gradient-to-r from-wheat-500 to-wheat-600 text-white shadow-md shadow-wheat-500/20'
                    : 'text-navy-200 hover:bg-white/10 hover:text-white'
                  }`}
              >
                <Icon className="w-5 h-5 flex-shrink-0" />
                <div
                  className={`flex-1 flex items-center gap-2 min-w-0 whitespace-nowrap transition-opacity duration-200 motion-reduce:transition-none ${
                    collapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'
                  }`}
                >
                  <div className="flex-1 text-left min-w-0">
                    <div className="font-family-devanagari text-xs leading-tight truncate">
                      {item.labelHindi}
                    </div>
                    <div className="text-xs opacity-70 truncate">{item.labelEnglish}</div>
                  </div>
                  {count > 0 && (
                    <span className="flex-shrink-0 w-5 h-5 rounded-full bg-red-500 text-white text-xs flex items-center justify-center font-bold">
                      {count > 9 ? '9+' : count}
                    </span>
                  )}
                </div>
                {collapsed && count > 0 && (
                  <span className="absolute right-2 top-2 w-2 h-2 rounded-full bg-red-500" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Footer */}
        <div
          className={`px-3 py-3 border-t border-navy-800 whitespace-nowrap transition-opacity duration-200 motion-reduce:transition-none ${
            collapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div className="text-xs text-navy-400 leading-tight">
            <div className="font-semibold text-navy-300">MPSCSC — बैतूल</div>
            <div>जिला प्रबंधक लॉगिन</div>
            <div className="mt-1 text-navy-500">KMS 2026-27</div>
          </div>
        </div>

        {/* Pin / Collapse toggle */}
        <button
          onClick={() => setPinned((p) => !p)}
          className="absolute -right-3 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-navy-700 border border-navy-600 flex items-center justify-center text-navy-200 hover:bg-navy-600 transition-colors shadow-md z-10"
          title={pinned ? 'Auto-collapse sidebar on mouse leave' : 'Pin sidebar open'}
          aria-label={pinned ? 'Unpin sidebar' : 'Pin sidebar open'}
        >
          {pinned ? (
            <ChevronLeft className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
        </button>
      </aside>
    </div>
  );
}
