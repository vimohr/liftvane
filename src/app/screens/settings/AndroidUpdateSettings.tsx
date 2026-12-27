import {
  IonButton,
  IonItem,
  IonLabel,
  IonList,
  IonListHeader,
  IonNote,
  useIonToast,
} from '@ionic/react';
import { useState } from 'react';
import { useApp } from '@/app/AppContext';
import { errorMessage } from '@/app/format';
import { getActiveWorkoutId } from '@/db/repositories/workouts';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { downloadAndroidUpdate } from '@/services/appUpdates';
import { useAppUpdates } from '@/state/appUpdates';
import { useConnectivity } from '@/state/connectivity';

export function AndroidUpdateSettings() {
  const { db, platform } = useApp();
  const { result, checking, check, error } = useAppUpdates();
  const online = useConnectivity((state) => state.online);
  const activeWorkout = useLiveQuery(getActiveWorkoutId, [], ['workouts']);
  const [downloading, setDownloading] = useState(false);
  const [presentToast] = useIonToast();
  if (platform !== 'android') return null;

  const release = result?.status === 'available' ? result.release : null;
  const download = async () => {
    if (!release) return;
    setDownloading(true);
    try {
      await downloadAndroidUpdate(db, release);
    } catch (error) {
      await presentToast({ message: errorMessage(error), duration: 5000, color: 'danger' });
    } finally {
      setDownloading(false);
    }
  };
  const message = checking
    ? 'Checking for updates…'
    : error
      ? error
      : result?.status === 'blocked'
        ? result.message
        : release
          ? `Version ${release.versionName} is available.`
          : result?.status === 'current'
            ? 'You have the latest published version.'
            : result?.status === 'unpublished'
              ? 'No Android release has been published yet.'
              : 'Updates are checked when you open the app with an internet connection.';

  return (
    <IonList inset>
      <IonListHeader>
        <IonLabel>App updates</IonLabel>
      </IonListHeader>
      {result && (
        <IonItem>
          <IonLabel>Installed version</IonLabel>
          <IonNote slot="end">
            {result.installed.versionName} ({result.installed.versionCode})
          </IonNote>
        </IonItem>
      )}
      <IonItem lines="none">
        <IonNote
          color={error || result?.status === 'blocked' ? 'warning' : undefined}
          style={{ padding: '8px 0', lineHeight: 1.5 }}
        >
          {message}
        </IonNote>
      </IonItem>
      <IonItem lines="none">
        <IonButton
          fill="outline"
          disabled={!online || checking || downloading}
          onClick={() => void check(true)}
        >
          Check for updates
        </IonButton>
        {release && (
          <IonButton
            disabled={
              !online ||
              checking ||
              downloading ||
              activeWorkout.loading ||
              Boolean(activeWorkout.error) ||
              activeWorkout.data !== null
            }
            onClick={() => void download()}
          >
            {downloading ? 'Saving backup…' : 'Download update'}
          </IonButton>
        )}
      </IonItem>
      {release && (
        <IonItem lines="none">
          <IonNote style={{ padding: '6px 0 12px', lineHeight: 1.5 }}>
            {activeWorkout.data
              ? 'Finish your current workout before updating. '
              : 'A backup is saved on this device before downloading. '}
            Open the downloaded APK and install it as an update. Keep Liftvane installed to preserve
            your workouts. Use Export backup below to keep a copy outside the app.
          </IonNote>
        </IonItem>
      )}
    </IonList>
  );
}
