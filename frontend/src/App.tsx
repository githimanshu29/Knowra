// React root application component orchestrating lazy-loaded views inside AppShell
import React, { Suspense, lazy } from 'react';
import { useAppSelector } from './store/index.js';
import { AppShell } from './components/layout/AppShell.js';
import { Skeleton } from './components/ui/Skeleton.js';
import { AuthModal } from './components/AuthModal.js';
import { EvidenceDrawer } from './components/EvidenceDrawer.js';
import { PermissionsModal } from './components/PermissionsModal.js';

const LandingPageView = lazy(() =>
  import('./components/LandingPageView.js').then((m) => ({ default: m.LandingPageView }))
);
const NeuralChatView = lazy(() =>
  import('./components/NeuralChatView.js').then((m) => ({ default: m.NeuralChatView }))
);
const KnowledgeVaultView = lazy(() =>
  import('./components/KnowledgeVaultView.js').then((m) => ({ default: m.KnowledgeVaultView }))
);
const SecurityConsoleView = lazy(() =>
  import('./components/SecurityConsoleView.js').then((m) => ({ default: m.SecurityConsoleView }))
);
const TelemetryView = lazy(() =>
  import('./components/TelemetryView.js').then((m) => ({ default: m.TelemetryView }))
);

// Loading placeholder while lazy-loaded route chunk resolves
// returns: React.JSX.Element
const ViewFallback: React.FC = () => (
  <div className="space-y-4 py-4" aria-busy="true" aria-label="Loading view">
    <Skeleton className="h-8 w-56" />
    <Skeleton className="h-28 w-full" />
    <div className="grid gap-4 md:grid-cols-2">
      <Skeleton className="h-44 w-full" />
      <Skeleton className="h-44 w-full" />
    </div>
  </div>
);

// Root application layout routing authenticated workspaces and logged-out overview
// returns: React.JSX.Element
export const App: React.FC = () => {
  const { activeView } = useAppSelector((state) => state.ui);
  const { isAuthenticated } = useAppSelector((state) => state.auth);

  const showLanding = !isAuthenticated;
  const currentView = activeView === 'landing' ? 'intelligence' : activeView;

  return (
    <>
      <AppShell activeView={currentView}>
        <Suspense fallback={<ViewFallback />}>
          {showLanding && <LandingPageView />}
          {!showLanding && currentView === 'intelligence' && <NeuralChatView />}
          {!showLanding && currentView === 'vault' && <KnowledgeVaultView />}
          {!showLanding && currentView === 'security' && <SecurityConsoleView />}
          {!showLanding && currentView === 'telemetry' && <TelemetryView />}
        </Suspense>
      </AppShell>

      <AuthModal />
      <EvidenceDrawer />
      <PermissionsModal />
    </>
  );
};

export default App;
