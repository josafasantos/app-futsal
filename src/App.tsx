import React, { lazy, Suspense, useEffect, useState } from 'react';
import { newTestDay, TEST_SESSION_KEY } from './data/testSession';
import { observeMemberSession } from './auth';
import { AppProvider, useApp } from './context/AppContext';
import { Header } from './components/Header';
import { Navigation } from './components/Navigation';
import { CourtView } from './components/CourtView';
import { QueueView } from './components/QueueView';
import { PresenceView } from './components/PresenceView';
import { GroupAccessGate } from './components/GroupAccessGate';
const loadReports = () => import('./components/ReportsView');
const loadRules = () => import('./components/RulesView');
const ReportsView = lazy(() => loadReports().then(module => ({ default: module.ReportsView })));
const RulesView = lazy(() => loadRules().then(module => ({ default: module.RulesView })));

const MainContent: React.FC = () => {
  const { activeTab } = useApp();

  useEffect(() => {
    const preload = () => { void Promise.all([loadReports(), loadRules()]).catch(() => {}); };
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(preload, { timeout: 2000 });
      return () => window.cancelIdleCallback(idle);
    }
    const timeout = window.setTimeout(preload, 1000);
    return () => window.clearTimeout(timeout);
  }, []);

  return (
    <main className="w-full min-w-0 max-w-6xl mx-auto px-3 sm:px-4 pt-3 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] md:pb-8">
      <Navigation />
      {activeTab === 'court' && <CourtView />}
      {activeTab === 'queue' && <QueueView />}
      {activeTab === 'presence' && <PresenceView />}
      <Suspense fallback={<p role="status" className="p-4 text-slate-300">Carregando…</p>}>
        {activeTab === 'reports' && <ReportsView />}
        {activeTab === 'rules' && <RulesView />}
      </Suspense>
    </main>
  );
};

export const App: React.FC = () => {
  const [testMode, setTestMode] = useState(() => {
    try { return sessionStorage.getItem(TEST_SESSION_KEY) !== null; }
    catch { return false; }
  });
  const [memberStatus, setMemberStatus] = useState<'loading' | 'signed_in' | 'signed_out'>('loading');

  useEffect(() => {
    if (testMode) return;
    setMemberStatus('loading');
    return observeMemberSession(signedIn => {
      setMemberStatus(signedIn ? 'signed_in' : 'signed_out');
    });
  }, [testMode]);

  const enterTestMode = () => {
    try {
      sessionStorage.setItem(TEST_SESSION_KEY, JSON.stringify(newTestDay()));
      setTestMode(true);
    } catch {
      // ignore storage errors
    }
  };

  if (!testMode && memberStatus === 'loading') {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center p-4 text-sm">
        <p role="status">Verificando acesso…</p>
      </div>
    );
  }

  if (!testMode && memberStatus === 'signed_out') {
    return <GroupAccessGate onEnterTestMode={enterTestMode} />;
  }

  return (
    <AppProvider key={testMode ? 'test' : 'official'} testMode={testMode} onModeChange={setTestMode}>
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] selection:bg-emerald-500 selection:text-white">
        <Header />
        <div className="flex-1">
          <MainContent />
        </div>
      </div>
    </AppProvider>
  );
};

export default App;
