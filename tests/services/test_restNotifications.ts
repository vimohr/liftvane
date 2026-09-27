import { beforeEach, describe, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ name: 'android' }));
const notifications = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  checkExactNotificationSetting: vi.fn(),
  changeExactNotificationSetting: vi.fn(),
  cancel: vi.fn(),
  schedule: vi.fn(),
}));
const app = vi.hoisted(() => ({ getState: vi.fn() }));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => platform.name,
    isNativePlatform: () => platform.name !== 'web',
  },
}));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: notifications }));
vi.mock('@capacitor/app', () => ({ App: app }));

// The module caches the permission prompt, so each test imports a fresh copy.
const load = () => import('@/services/restNotifications');

function exactAlarm(state: 'granted' | 'denied') {
  notifications.checkExactNotificationSetting.mockResolvedValue({ exact_alarm: state });
}

function scheduled() {
  const [call] = notifications.schedule.mock.calls;
  return call?.[0].notifications[0];
}

beforeEach(() => {
  vi.resetModules();
  for (const mock of [...Object.values(notifications), app.getState]) mock.mockReset();
  platform.name = 'android';
  notifications.checkPermissions.mockResolvedValue({ display: 'granted' });
  notifications.cancel.mockResolvedValue(undefined);
  notifications.schedule.mockResolvedValue({ notifications: [{ id: 4101 }] });
});

describe('scheduleRestNotification', () => {
  it('schedules an inexact alarm instead of opening the settings when exact alarms are denied', async () => {
    exactAlarm('denied');
    const { scheduleRestNotification } = await load();
    await scheduleRestNotification(Date.now() + 90_000, 'Next: Bench Press');
    expect(scheduled()).toMatchObject({ id: 4101, isExactNotification: false });
    expect(notifications.changeExactNotificationSetting).not.toHaveBeenCalled();
  });

  it('schedules an exact alarm when the user allowed it', async () => {
    exactAlarm('granted');
    const { scheduleRestNotification } = await load();
    const endsAt = Date.now() + 90_000;
    await scheduleRestNotification(endsAt, 'Time for your next set.');
    expect(scheduled()).toMatchObject({
      isExactNotification: true,
      schedule: { at: new Date(endsAt), allowWhileIdle: true },
    });
  });

  it('does not query the Android-only alarm setting on iOS', async () => {
    platform.name = 'ios';
    const { scheduleRestNotification } = await load();
    await scheduleRestNotification(Date.now() + 60_000, 'Next set');
    expect(notifications.checkExactNotificationSetting).not.toHaveBeenCalled();
    expect(scheduled()).toMatchObject({ isExactNotification: true });
  });

  it('does nothing when notifications are denied or in the browser', async () => {
    notifications.checkPermissions.mockResolvedValue({ display: 'denied' });
    await (await load()).scheduleRestNotification(Date.now() + 60_000, 'Next set');
    vi.resetModules();
    platform.name = 'web';
    await (await load()).scheduleRestNotification(Date.now() + 60_000, 'Next set');
    expect(notifications.schedule).not.toHaveBeenCalled();
  });
});

describe('cancelRestNotificationIfActive', () => {
  it('cancels the pending notification while the app is in the foreground', async () => {
    app.getState.mockResolvedValue({ isActive: true });
    await (await load()).cancelRestNotificationIfActive();
    expect(notifications.cancel).toHaveBeenCalledWith({ notifications: [{ id: 4101 }] });
  });

  it('keeps the pending notification while the app is in the background', async () => {
    app.getState.mockResolvedValue({ isActive: false });
    await (await load()).cancelRestNotificationIfActive();
    expect(notifications.cancel).not.toHaveBeenCalled();
  });
});

describe('precise alerts', () => {
  it('reports and requests the Android exact-alarm setting', async () => {
    exactAlarm('denied');
    notifications.changeExactNotificationSetting.mockResolvedValue({ exact_alarm: 'granted' });
    const { getPreciseAlertStatus, requestPreciseAlerts } = await load();
    expect(await getPreciseAlertStatus()).toBe('denied');
    expect(await requestPreciseAlerts()).toBe('granted');
  });

  it('needs no permission outside Android', async () => {
    platform.name = 'ios';
    const { getPreciseAlertStatus, requestPreciseAlerts } = await load();
    expect(await getPreciseAlertStatus()).toBe('not-needed');
    expect(await requestPreciseAlerts()).toBe('not-needed');
    expect(notifications.changeExactNotificationSetting).not.toHaveBeenCalled();
  });
});
