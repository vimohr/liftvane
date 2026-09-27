import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

const REST_NOTIFICATION_ID = 4101;

let permission: Promise<boolean> | null = null;

function ensurePermission(): Promise<boolean> {
  permission ??= (async () => {
    const current = await LocalNotifications.checkPermissions();
    if (current.display === 'granted') return true;
    if (current.display === 'denied') return false;
    return (await LocalNotifications.requestPermissions()).display === 'granted';
  })();
  return permission;
}

/**
 * Schedules a local notification for the end of a rest period so the user is alerted while the
 * app is in the background. Only used on native platforms.
 */
export async function scheduleRestNotification(endsAt: number, body: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if (!(await ensurePermission())) return;
  await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
  await LocalNotifications.schedule({
    notifications: [
      {
        id: REST_NOTIFICATION_ID,
        title: 'Rest is over',
        body,
        schedule: { at: new Date(endsAt), allowWhileIdle: true },
      },
    ],
  });
}

export async function cancelRestNotification(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
}
