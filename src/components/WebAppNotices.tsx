import { IonToast, useIonToast } from '@ionic/react';
import { useState } from 'react';
import { useApp } from '@/app/AppContext';
import { errorMessage } from '@/app/format';
import { getActiveWorkoutId } from '@/db/repositories/workouts';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { useWebApp } from '@/state/webApp';

/** Offline readiness, new versions and failed saves of the web app. */
export function WebAppNotices() {
  const { flush } = useApp();
  const { offlineReady, activateUpdate, saveFailed } = useWebApp();
  const [postponed, setPostponed] = useState(false);
  const [presentToast] = useIonToast();
  const activeWorkout = useLiveQuery(getActiveWorkoutId, [], ['workouts']);

  const save = async () => {
    await flush?.();
    useWebApp.setState({ saveFailed: false });
  };
  const retrySave = () =>
    void save().catch((error: unknown) =>
      presentToast({ message: errorMessage(error), duration: 5000, color: 'danger' }),
    );
  const update = () =>
    void save()
      .then(activateUpdate)
      .catch((error: unknown) =>
        presentToast({ message: errorMessage(error), duration: 5000, color: 'danger' }),
      );

  return (
    <>
      <IonToast
        isOpen={offlineReady}
        message="Ready to work offline."
        duration={2500}
        position="top"
        onDidDismiss={() => useWebApp.setState({ offlineReady: false })}
      />
      <IonToast
        isOpen={activateUpdate !== null && !postponed && activeWorkout.data === null}
        message="A new version of Liftvane is ready."
        position="top"
        buttons={[
          { text: 'Update', handler: update },
          { text: 'Later', role: 'cancel' },
        ]}
        onDidDismiss={() => setPostponed(true)}
      />
      <IonToast
        isOpen={saveFailed}
        message="Your latest changes are not saved. Free up storage on this device, then try again."
        color="danger"
        position="top"
        buttons={[{ text: 'Try again', handler: retrySave }]}
        onDidDismiss={() => useWebApp.setState({ saveFailed: false })}
      />
    </>
  );
}
