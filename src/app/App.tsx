import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { IonApp, IonRouterOutlet, useIonRouter } from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { Suspense, use, useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Route } from 'react-router-dom';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AndroidUpdateNotice } from '@/components/AndroidUpdateNotice';
import { FatalError } from '@/components/FatalError';
import { Splash } from '@/components/Splash';
import { openAppDatabase, type OpenedDatabase } from '@/db/open';
import { getSettings, updateSettings, type DeepPartial } from '@/db/repositories/settings';
import { useRevealFocusedField } from '@/hooks/useRevealFocusedField';
import { startConnectivityMonitoring } from '@/state/connectivity';
import { savePreMigrationSnapshot } from '@/services/updateBackups';
import type { AppSettings } from '@/types/settings';
import { AppContext, type AppContextValue } from './AppContext';
import { ExerciseDetailPage } from './screens/progress/ExerciseDetailPage';
import { SettingsPage } from './screens/settings/SettingsPage';
import { WorkoutPage } from './screens/workout/WorkoutPage';
import { Tabs } from './Tabs';

interface Boot {
  opened: OpenedDatabase;
  settings: AppSettings;
}

async function boot(): Promise<Boot> {
  const opened = await openAppDatabase({
    beforeSchemaUpgrade: async (db, _from, to) => {
      if (Capacitor.getPlatform() === 'android') await savePreMigrationSnapshot(db, to);
    },
  });
  const settings = await getSettings(opened.db);
  // Connectivity drives the coach and optional updates; a failure must not block logging.
  startConnectivityMonitoring().catch((error: unknown) =>
    console.warn('Network status unavailable', error),
  );
  return { opened, settings };
}

let bootPromise: Promise<Boot> | null = null;
const getBoot = () => (bootPromise ??= boot());

export function App() {
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    bootPromise = null;
    setAttempt((value) => value + 1);
  };
  return (
    <IonApp>
      <ErrorBoundary
        key={attempt}
        fallback={(error) => <FatalError error={error} onRetry={retry} />}
      >
        <Suspense fallback={<Splash />}>
          <Bootstrapped />
        </Suspense>
      </ErrorBoundary>
    </IonApp>
  );
}

function hideSplash(): void {
  SplashScreen.hide().catch((error: unknown) =>
    console.warn('Could not hide the splash screen', error),
  );
}

function Bootstrapped() {
  const { opened, settings: initialSettings } = use(getBoot());
  const { db, platform, flush } = opened;
  const [settings, setSettings] = useState(initialSettings);

  useEffect(hideSplash, []);
  useRevealFocusedField();

  useEffect(
    () =>
      db.subscribe((tables) => {
        if (!tables.has('settings') && !tables.has('*')) return;
        getSettings(db).then(setSettings, (error: unknown) =>
          console.error('Could not reload settings', error),
        );
      }),
    [db],
  );

  useEffect(() => {
    if (!flush) return;
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        flush().catch((error: unknown) => console.error('Could not save browser data', error));
      }
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [flush]);

  const update = useCallback(
    async (patch: DeepPartial<AppSettings>) => {
      const next = await updateSettings(db, patch);
      setSettings(next);
      return next;
    },
    [db],
  );

  const value = useMemo<AppContextValue>(
    () => ({ db, platform, settings, updateSettings: update, flush }),
    [db, platform, settings, update, flush],
  );

  return (
    <AppContext value={value}>
      <IonReactRouter>
        <HardwareBackButton />
        <AndroidUpdateNotice />
        <IonRouterOutlet>
          <Route path="/tabs/*" element={<Tabs />} />
          <Route path="/workout" element={<WorkoutPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/exercise/:exerciseId" element={<ExerciseDetailPage />} />
          <Route path="/" element={<Navigate to="/tabs/today" replace />} />
          <Route path="*" element={<Navigate to="/tabs/today" replace />} />
        </IonRouterOutlet>
      </IonReactRouter>
    </AppContext>
  );
}

/** On Android, leaves the app when the back button is pressed at the root of the navigation stack. */
function HardwareBackButton() {
  const router = useIonRouter();
  useEffect(() => {
    const handler = (event: Event) => {
      (
        event as CustomEvent<{ register: (priority: number, callback: () => void) => void }>
      ).detail.register(-1, () => {
        if (!router.canGoBack()) {
          CapacitorApp.exitApp().catch((error: unknown) =>
            console.warn('Could not exit the app', error),
          );
        }
      });
    };
    document.addEventListener('ionBackButton', handler);
    return () => document.removeEventListener('ionBackButton', handler);
  }, [router]);
  return null;
}
