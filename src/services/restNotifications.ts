import { App } from '@capacitor/app';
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
 * Whether rest alerts fire on time. Android 12+ may delay alarms by a large fraction of the rest
 * unless the user allows "Alarms & reminders" (denied by default since Android 14); other platforms
 * need no permission.
 */
export type PreciseAlertStatus = 'granted' | 'denied' | 'not-needed';

export async function getPreciseAlertStatus(): Promise<PreciseAlertStatus> {
  if (Capacitor.getPlatform() !== 'android') return 'not-needed';
  const { exact_alarm } = await LocalNotifications.checkExactNotificationSetting();
  return exact_alarm === 'granted' ? 'granted' : 'denied';
}

/** Opens the system "Alarms & reminders" screen and resolves with the status once the user returns. */
export async function requestPreciseAlerts(): Promise<PreciseAlertStatus> {
  if (Capacitor.getPlatform() !== 'android') return 'not-needed';
  const { exact_alarm } = await LocalNotifications.changeExactNotificationSetting();
  return exact_alarm === 'granted' ? 'granted' : 'denied';
}

/**
 * Schedules a local notification for the end of a rest period so the user is alerted while the
 * app is in the background. Only used on native platforms.
 */
export async function scheduleRestNotification(endsAt: number, body: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if (!(await ensurePermission())) return;
  // Asking for an exact alarm without the permission makes the plugin open the system settings
  // screen on every call, so the alarm is only marked exact when the user has already allowed it.
  const exact = (await getPreciseAlertStatus()) !== 'denied';
  await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
  await LocalNotifications.schedule({
    notifications: [
      {
        id: REST_NOTIFICATION_ID,
        title: 'Rest is over',
        body,
        schedule: { at: new Date(endsAt), allowWhileIdle: true },
        isExactNotification: exact,
      },
    ],
  });
}

export async function cancelRestNotification(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
}

/**
 * Cancels a pending rest notification only while the app is in the foreground, where the timer
 * bar has already alerted the user. In the background the notification is the only alert, and an
 * inexact alarm may still be waiting for the system to deliver it.
 */
export async function cancelRestNotificationIfActive(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if ((await App.getState()).isActive) await cancelRestNotification();
}
