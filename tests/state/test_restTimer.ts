import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const service = vi.hoisted(() => ({
  scheduleRestNotification: vi.fn(),
  cancelRestNotification: vi.fn(),
  cancelRestNotificationIfActive: vi.fn(),
}));
vi.mock('@/services/restNotifications', () => service);

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
    key: (index) => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
}

// The store restores itself from storage when the module loads, so each test imports it afresh.
const load = async () => (await import('@/state/restTimer')).useRestTimer;

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('localStorage', memoryStorage());
  for (const mock of Object.values(service)) mock.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('rest timer', () => {
  it('schedules a notification for the end of the rest', async () => {
    const timer = await load();
    timer.getState().start(90, 'Bench Press · set 2');
    expect(service.scheduleRestNotification).toHaveBeenCalledWith(
      timer.getState().endsAt,
      'Next: Bench Press · set 2',
    );
  });

  it('cancels the notification when the user ends the rest', async () => {
    const timer = await load();
    timer.getState().start(90);
    timer.getState().stop();
    expect(timer.getState().endsAt).toBeNull();
    expect(service.cancelRestNotification).toHaveBeenCalledOnce();
  });

  it('keeps a background notification when the rest runs out', async () => {
    const timer = await load();
    timer.getState().start(90);
    timer.getState().expire();
    expect(timer.getState().endsAt).toBeNull();
    expect(service.cancelRestNotificationIfActive).toHaveBeenCalledOnce();
    expect(service.cancelRestNotification).not.toHaveBeenCalled();
  });

  it('restores a running rest after a reload', async () => {
    (await load()).getState().start(120, 'Row');
    vi.resetModules();
    const restored = (await load()).getState();
    expect(restored.endsAt).toBeGreaterThan(Date.now());
    expect(restored.label).toBe('Row');
  });
});
