/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider } from './context/AuthContext.tsx';
import { TrialAccessProvider, useTrialAccess } from './context/TrialAccessContext.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import { initUiEffectsMode } from './utils/uiEffects.ts';
import { initUiThemeMode } from './utils/uiTheme.ts';
import { lazyWithRetry } from './utils/lazyWithRetry.ts';
import './index.css';

const IntroductionPinLandingPage = lazyWithRetry(() =>
  import('./components/IntroductionPinLandingPage.tsx').then((m) => ({
    default: m.IntroductionPinLandingPage,
  }))
);

const LazyApp = lazyWithRetry(() => import('./App.tsx'));

function AppEntryGate() {
  const { accessReady, isBenchEntryAuthorized } = useTrialAccess();
  const prevAuthorizedRef = useRef<boolean | null>(null);
  const [showWelcomeOnEntry, setShowWelcomeOnEntry] = useState(false);

  useEffect(() => {
    if (!accessReady) return;
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const isAutostart = params?.get('autostart') === '1';

    if (prevAuthorizedRef.current === false && isBenchEntryAuthorized && !isAutostart) {
      setShowWelcomeOnEntry(true);
    }
    if (!isBenchEntryAuthorized) {
      setShowWelcomeOnEntry(false);
    }
    prevAuthorizedRef.current = isBenchEntryAuthorized;
  }, [accessReady, isBenchEntryAuthorized]);

  if (!accessReady) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#060B14] text-[#EAF3FF] font-body">
        <div className="text-center space-y-2">
          <div className="font-hud text-lg font-bold tracking-wide text-[#EAF3FF]">
            AutoElectric Lab Pro
          </div>
          <p className="font-mono text-xs text-[#91A4BD]">
            Checking workstation PIN verification...
          </p>
        </div>
      </div>
    );
  }

  if (!isBenchEntryAuthorized) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen w-full bg-[#060B12] text-[#E6EEF8] flex items-center justify-center p-6 font-mono text-xs uppercase tracking-widest">
            Initializing AutoElectric Lab PRO...
          </div>
        }
      >
        <IntroductionPinLandingPage />
      </Suspense>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen w-full bg-[#060B12] text-[#E6EEF8] flex items-center justify-center p-6 font-mono text-xs uppercase tracking-widest">
          Loading AutoElectric Lab PRO Workbench...
        </div>
      }
    >
      <LazyApp initialShowWelcomeOnEntry={showWelcomeOnEntry} />
    </Suspense>
  );
}

initUiEffectsMode();
initUiThemeMode();

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary variant="root" label="AutoElectric Lab Pro">
    <AuthProvider>
      <TrialAccessProvider>
        <AppEntryGate />
      </TrialAccessProvider>
    </AuthProvider>
  </AppErrorBoundary>
);
