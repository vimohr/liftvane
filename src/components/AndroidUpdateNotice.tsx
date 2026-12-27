import { App as CapacitorApp } from '@capacitor/app';
import { IonToast, useIonRouter } from '@ionic/react';
import { useEffect } from 'react';
import { useApp } from '@/app/AppContext';
import { getActiveWorkoutId } from '@/db/repositories/workouts';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { useAppUpdates } from '@/state/appUpdates';
import { useConnectivity } from '@/state/connectivity';

/** Checks on launch, reconnection, and foregrounding; the service throttles repeat requests. */
export function AndroidUpdateNotice() {
  const { platform } = useApp();
  const router = useIonRouter();
  const { result, dismissedVersion, dismiss } = useAppUpdates();
  const activeWorkout = useLiveQuery(getActiveWorkoutId, [], ['workouts']);

  useEffect(() => {
    if (platform !== 'android') return;
    let disposed = false;
    const check = (force = false) => {
      if (!disposed && useConnectivity.getState().online)
        void useAppUpdates.getState().check(force);
    };
    check();
    const unsubscribe = useConnectivity.subscribe((state, previous) => {
      if (state.online && !previous.online) check(Boolean(useAppUpdates.getState().error));
    });
    const listener = CapacitorApp.addListener('resume', () => check());
    return () => {
      disposed = true;
      unsubscribe();
      listener
        .then((handle) => handle.remove())
        .catch((error: unknown) => console.warn('Could not remove the update listener', error));
    };
  }, [platform]);

  const release = result?.status === 'available' ? result.release : null;
  if (platform !== 'android' || !release) return null;
  return (
    <IonToast
      isOpen={
        !activeWorkout.loading &&
        !activeWorkout.error &&
        activeWorkout.data === null &&
        dismissedVersion !== release.versionCode
      }
      message={`Liftvane ${release.versionName} is available.`}
      duration={10000}
      position="top"
      buttons={[
        { text: 'View update', handler: () => router.push('/settings') },
        { text: 'Later', role: 'cancel' },
      ]}
      onDidDismiss={() => dismiss(release.versionCode)}
    />
  );
}
