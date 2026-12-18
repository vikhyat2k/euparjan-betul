import React, { useState, useRef, useEffect, Component, Suspense, lazy } from 'react';

function isChunkLoadError(error) {
  const msg = String(error?.message || error || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    error?.name === 'ChunkLoadError'
  );
}

function lazyWithRetry(importer) {
  return lazy(() =>
    importer().catch((err) => {
      if (isChunkLoadError(err) && typeof window !== 'undefined') {
        const lastReload = Number(sessionStorage.getItem('euparjan_chunk_reload') || 0);
        if (!lastReload || Date.now() - lastReload > 15000) {
          sessionStorage.setItem('euparjan_chunk_reload', String(Date.now()));
          window.location.reload();
          return new Promise(() => {});
        }
      }
      throw err;
    })
  );
}

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError) {
      const chunkErr = isChunkLoadError(this.state.error);
      return (
        <div style={{ padding: '32px', fontFamily: 'monospace', background: '#fff0f0', border: '2px solid red', borderRadius: '12px', margin: '24px' }}>
          <h2 style={{ color: 'red' }}>⚠ Module Crashed</h2>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: '12px', color: '#333', marginTop: '12px' }}>
            {this.state.error?.message}\n\n{this.state.error?.stack}
          </pre>
          <button
            onClick={() => {
              if (chunkErr) {
                window.location.reload();
              } else {
                this.setState({ hasError: false, error: null });
              }
            }}
            style={{ marginTop: '16px', padding: '8px 16px', background: '#1a1a2e', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer' }}
          >
            {chunkErr ? 'Reload App (New Version Available)' : 'Retry'}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

import { Sidebar } from './components/layout/Sidebar.jsx';
import { TopBar } from './components/layout/TopBar.jsx';
import { CommandPalette } from './components/ui/CommandPalette.jsx';
import { useAllReportMeta } from './hooks/useReportData.js';
import { useAlertAggregation } from './hooks/useAlertAggregation.js';
import { syncScraperOutputs } from './utils/scraperSync.js';

const SummaryDashboard = lazyWithRetry(() => import('./modules/dashboard/SummaryDashboard.jsx').then((m) => ({ default: m.SummaryDashboard })));
const ProcurementOverview = lazyWithRetry(() => import('./modules/procurement/ProcurementOverview.jsx').then((m) => ({ default: m.ProcurementOverview })));
const Messenger = lazyWithRetry(() => import('./modules/transport/Messenger.jsx').then((m) => ({ default: m.Messenger })));
const SocietyTransportReport = lazyWithRetry(() => import('./modules/transport/SocietyTransportReport.jsx').then((m) => ({ default: m.SocietyTransportReport })));
const SlotReports = lazyWithRetry(() => import('./modules/slot/SlotReports.jsx').then((m) => ({ default: m.SlotReports })));
const MappingReport = lazyWithRetry(() => import('./modules/reports/MappingReport.jsx').then((m) => ({ default: m.MappingReport })));
const PendingAcNoteReport = lazyWithRetry(() => import('./modules/acceptance/PendingAcNoteReport.jsx').then((m) => ({ default: m.PendingAcNoteReport })));
const GunnyBagAlerts = lazyWithRetry(() => import('./modules/gunnybag/GunnyBagAlerts.jsx').then((m) => ({ default: m.GunnyBagAlerts })));
const StaffDirectory = lazyWithRetry(() => import('./modules/directory/StaffDirectory.jsx'));

function ModuleLoader() {
  return (
    <div className="flex items-center justify-center h-64">
      <div className="flex items-center gap-3 px-5 py-3 rounded-xl bg-white border border-gray-200 shadow-sm text-sm text-navy-700 font-medium">
        <div className="w-4 h-4 border-2 border-navy-600 border-t-transparent rounded-full animate-spin" />
        <span>Loading module...</span>
      </div>
    </div>
  );
}

const MODULE_META = {
  dashboard: {
    titleHindi: 'मुख्य डैशबोर्ड',
    titleEnglish: 'Summary Dashboard',
    subtitle: 'उपार्जन डैशबोर्ड — बैतूल KMS 2026-27',
    moduleName: 'dashboard',
  },
  procurement: {
    titleHindi: 'खरीदी अवलोकन',
    titleEnglish: 'Procurement Overview',
    subtitle: 'Module 1 — Procurement Overview',
    moduleName: 'procurement',
  },
  messenger: {
    titleHindi: 'मैसेंजर',
    titleEnglish: 'Messenger',
    subtitle: 'Transport & AC Note WhatsApp Generator',
    moduleName: 'messenger',
  },
  societytransport: {
    titleHindi: 'परिवहन, मेपिंग एवं परिवहनकर्ता',
    titleEnglish: 'Transport, Mapping & Fleet',
    subtitle: 'समिति व गोदाम परिवहन, मेपिंग प्लान, ट्रक चालान, AC नोट एवं केंद्र रूपांतरण',
    moduleName: 'societytransport',
  },
  slot: {
    titleHindi: 'स्लॉट रिपोर्ट्स',
    titleEnglish: 'Slot Booking Reports',
    subtitle: 'दिनांकवार उपज अनुमान व खरीदी तुलना — बैतूल 2026-27',
    moduleName: 'slot',
  },
  mappingreport: {
    titleHindi: 'केंद्र स्तरीय रिपोर्ट',
    titleEnglish: 'Level Reports',
    subtitle: 'गोदाम/समिति/मंडी स्तरीय खरीदी व परिवहन विश्लेषण',
    moduleName: 'mappingreport',
  },
  pendingac: {
    titleHindi: 'स्वीकृति पत्रक (Pending AC Note)',
    titleEnglish: 'Pending AC Note Report',
    subtitle: 'गोदाम स्तरीय बनाम सोसाइटी मुख्य. लंबित स्वीकृति पत्रक (TC/HC - AC) विश्लेषण',
    moduleName: 'pendingac',
  },
  gunny: {
    titleHindi: 'वारदाना / बारदाना स्टॉक',
    titleEnglish: 'Gunny Bag Stock & Alerts',
    subtitle: 'लाइव Google Sheet बारदाना प्राप्त, खरीदी आधारित उपयोग एवं शेष दिन विश्लेषण',
    moduleName: 'gunny',
  },
  directory: {
    titleHindi: 'संपर्क निर्देशिका',
    titleEnglish: 'Staff Directory',
    subtitle: 'सोसायटी प्रबंधक व ऑपरेटर मोबाइल नंबर डेटाबेस',
    moduleName: 'directory',
  },
};

export default function App() {
  const [activeModule, setActiveModule] = useState('dashboard');
  const [navHistory, setNavHistory] = useState([]);
  const [moduleStates, setModuleStates] = useState({});
  const moduleStatesRef = useRef({});
  const [restoreTick, setRestoreTick] = useState(0);
  const [focusCenterId, setFocusCenterId] = useState(null);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [syncVersion, setSyncVersion] = useState(0);
  const exportRef = useRef(null);
  useAllReportMeta();
  const alertCounts = useAlertAggregation();

  const resolvedModule = MODULE_META[activeModule] ? activeModule : 'dashboard';
  const meta_obj = MODULE_META[resolvedModule];

  const setModuleStateSync = (moduleId, nextState) => {
    moduleStatesRef.current = { ...moduleStatesRef.current, [moduleId]: nextState };
  };

  const navigateToModule = (nextModule) => {
    const isMappingAlias = nextModule === 'transportmapping';
    const target = isMappingAlias
      ? 'societytransport'
      : (MODULE_META[nextModule] ? nextModule : 'dashboard');

    if (target === 'societytransport' && (isMappingAlias || nextModule === 'societytransport')) {
      const desiredMode = isMappingAlias ? 'mapping' : 'transport';
      const curMode = moduleStatesRef.current.societytransport?.workspaceMode || 'transport';
      if (resolvedModule === 'societytransport' && curMode === desiredMode) return;

      const prevSnapshot = {
        module: resolvedModule,
        state: moduleStatesRef.current[resolvedModule] || null,
        focusCenterId: resolvedModule === 'dashboard' ? focusCenterId : null,
      };
      const nextTransportState = {
        ...(moduleStatesRef.current.societytransport || {}),
        workspaceMode: desiredMode,
      };
      moduleStatesRef.current = { ...moduleStatesRef.current, societytransport: nextTransportState };
      setModuleStates((ms) => ({ ...ms, societytransport: nextTransportState }));
      setNavHistory((prev) => [...prev.slice(-29), prevSnapshot]);
      if (resolvedModule === 'dashboard') {
        setFocusCenterId(null);
      }
      if (resolvedModule === 'societytransport') {
        setRestoreTick((t) => t + 1);
      }
      setActiveModule('societytransport');
      return;
    }

    if (target === resolvedModule) return;
    const prevSnapshot = {
      module: resolvedModule,
      state: moduleStatesRef.current[resolvedModule] || null,
      focusCenterId: resolvedModule === 'dashboard' ? focusCenterId : null,
    };
    setNavHistory((prev) => [...prev.slice(-29), prevSnapshot]);
    if (resolvedModule === 'dashboard' && target !== 'dashboard') {
      setFocusCenterId(null);
    }
    setActiveModule(target);
  };

  const recordSubView = (moduleId, prevSnapshot, nextSnapshot) => {
    setNavHistory((prev) => [
      ...prev.slice(-29),
      { module: moduleId, state: prevSnapshot, focusCenterId: null },
    ]);
    setModuleStateSync(moduleId, nextSnapshot);
  };

  const handleNavigateBack = () => {
    setNavHistory((prev) => {
      if (prev.length === 0) return prev;
      const entry = prev[prev.length - 1];
      if (entry.state !== undefined) {
        moduleStatesRef.current = { ...moduleStatesRef.current, [entry.module]: entry.state };
        setModuleStates((ms) => ({ ...ms, [entry.module]: entry.state }));
      }
      if (entry.module === 'dashboard') {
        setFocusCenterId(entry.focusCenterId ?? null);
      } else {
        setFocusCenterId(null);
      }
      setActiveModule(entry.module);
      setRestoreTick((t) => t + 1);
      return prev.slice(0, -1);
    });
  };

  // Ctrl+K / Cmd+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Refresh active view when user triggers TopBar "Sync Scraper"
  useEffect(() => {
    const onSynced = () => setSyncVersion((v) => v + 1);
    window.addEventListener('euparjan:data-synced', onSynced);
    return () => window.removeEventListener('euparjan:data-synced', onSynced);
  }, []);

  // Auto-sync latest scraper outputs on load, window focus, and every 15s while visible
  useEffect(() => {
    let active = true;
    const runAutoSync = async () => {
      if (!active || document.visibilityState !== 'visible') return;
      const { synced, cleared } = await syncScraperOutputs();
      if (active && (synced.length > 0 || cleared.length > 0)) {
        setSyncVersion((v) => v + 1);
      }
    };

    runAutoSync();
    window.addEventListener('focus', runAutoSync);
    const interval = setInterval(runAutoSync, 15000);

    return () => {
      active = false;
      window.removeEventListener('focus', runAutoSync);
      clearInterval(interval);
    };
  }, []);

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--soft-bg)] text-[var(--soft-text)]">
      <Sidebar
        activeModule={resolvedModule}
        onNavigate={navigateToModule}
        alertCounts={alertCounts}
      />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopBar
          titleHindi={meta_obj.titleHindi}
          subtitle={meta_obj.subtitle}
          exportRef={exportRef}
          moduleName={meta_obj.moduleName}
          onOpenCommandPalette={() => setIsPaletteOpen(true)}
          canGoBack={navHistory.length > 0}
          onBack={handleNavigateBack}
        />
        <main
          ref={exportRef}
          key={syncVersion}
          className="flex-1 overflow-y-auto p-6 scrollbar-thin"
          id="main-content"
        >
          <ErrorBoundary>
            <Suspense fallback={<ModuleLoader />}>
              {resolvedModule === 'dashboard' && (
                <SummaryDashboard
                  key={restoreTick}
                  onNavigate={navigateToModule}
                  focusCenterId={focusCenterId}
                  onClearFocusCenter={() => setFocusCenterId(null)}
                  savedState={moduleStates.dashboard}
                  onNavigateSubView={(prevSnap, nextSnap) => recordSubView('dashboard', prevSnap, nextSnap)}
                  onSyncState={(snap) => setModuleStateSync('dashboard', snap)}
                  onRequestBack={navHistory.length > 0 ? handleNavigateBack : undefined}
                />
              )}
              {resolvedModule === 'procurement' && (
                <ProcurementOverview onNavigate={navigateToModule} />
              )}
              {resolvedModule === 'messenger' && (
                <Messenger
                  key={restoreTick}
                  savedState={moduleStates.messenger}
                  onNavigateSubView={(prevSnap, nextSnap) => recordSubView('messenger', prevSnap, nextSnap)}
                  onSyncState={(snap) => setModuleStateSync('messenger', snap)}
                />
              )}
              {resolvedModule === 'societytransport' && (
                <SocietyTransportReport
                  key={restoreTick}
                  savedState={moduleStates.societytransport}
                  onNavigateSubView={(prevSnap, nextSnap) => recordSubView('societytransport', prevSnap, nextSnap)}
                  onSyncState={(snap) => setModuleStateSync('societytransport', snap)}
                  onRequestBack={navHistory.length > 0 ? handleNavigateBack : undefined}
                />
              )}
              {resolvedModule === 'slot' && (
                <SlotReports
                  key={restoreTick}
                  onNavigate={navigateToModule}
                  savedState={moduleStates.slot}
                  onNavigateSubView={(prevSnap, nextSnap) => recordSubView('slot', prevSnap, nextSnap)}
                  onSyncState={(snap) => setModuleStateSync('slot', snap)}
                />
              )}
              {resolvedModule === 'mappingreport' && (
                <MappingReport onNavigate={navigateToModule} />
              )}
              {resolvedModule === 'gunny' && (
                <GunnyBagAlerts onNavigate={navigateToModule} />
              )}
              {resolvedModule === 'pendingac' && (
                <PendingAcNoteReport />
              )}
              {resolvedModule === 'directory' && (
                <StaffDirectory />
              )}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {isPaletteOpen && (
        <CommandPalette
          isOpen={isPaletteOpen}
          onClose={() => setIsPaletteOpen(false)}
          onNavigate={navigateToModule}
          onSelectCenter={(pcId) => {
            setNavHistory((prev) => [
              ...prev.slice(-29),
              {
                module: resolvedModule,
                state: moduleStatesRef.current[resolvedModule] || null,
                focusCenterId: resolvedModule === 'dashboard' ? focusCenterId : null,
              },
            ]);
            setFocusCenterId(pcId);
            setActiveModule('dashboard');
          }}
        />
      )}
    </div>
  );
}
