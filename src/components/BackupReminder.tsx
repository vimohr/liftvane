import { IonAlert, useIonToast } from '@ionic/react';
import { useEffect, useState } from 'react';
import { useApp } from '@/app/AppContext';
import { errorMessage, relativeDay } from '@/app/format';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import {
  getLastBackupAt,
  isBackupReminderDue,
  recordReminder,
  saveBackup,
} from '@/services/backupReminder';

/** Asks for a backup at the interval chosen in Settings, on launch and when the app is resumed. */
export function BackupReminder() {
  const { db, flush, settings } = useApp();
  const [presentToast] = useIonToast();
  const [open, setOpen] = useState(false);
  const lastBackup = useLiveQuery(getLastBackupAt, [], ['settings']);
  const intervalDays = settings.backupReminderDays;

  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      isBackupReminderDue(db, intervalDays).then(
        (due) => {
          if (due) setOpen(true);
        },
        (error: unknown) => console.error('Could not check the backup reminder', error),
      );
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [db, intervalDays]);

  const backUp = async () => {
    try {
      if (await saveBackup(db)) {
        // Without this, closing the app right away loses the record and it asks again.
        await flush?.();
        await presentToast({ message: 'Backup created.', duration: 2000, color: 'success' });
      }
    } catch (error) {
      await presentToast({ message: errorMessage(error), duration: 5000, color: 'danger' });
    }
  };
  const close = () => {
    setOpen(false);
    recordReminder(db)
      .then(() => flush?.())
      .catch((error: unknown) => console.error('Could not store the backup reminder', error));
  };

  const last = lastBackup.data
    ? `Your last backup: ${relativeDay(lastBackup.data)}.`
    : 'You have not made a backup yet.';
  return (
    <IonAlert
      isOpen={open}
      header="Back up your workouts?"
      message={`Your workouts are stored only on this device. ${last} You can change how often this appears in Settings.`}
      buttons={[
        { text: 'Not now', role: 'cancel' },
        { text: 'Back up now', handler: () => void backUp() },
      ]}
      onDidDismiss={close}
    />
  );
}
