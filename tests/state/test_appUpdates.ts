import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UpdateCheck } from '@/services/appUpdates';

const service = vi.hoisted(() => ({ checkAndroidUpdate: vi.fn() }));
vi.mock('@/services/appUpdates', () => service);

const current: UpdateCheck = {
  installed: {
    applicationId: 'io.github.vimohr.liftvane',
    versionCode: 2,
    versionName: '0.1.0',
    signingCertificateSha256: 'a'.repeat(64),
    sdkVersion: 36,
  },
  release: null,
  status: 'current',
  message: null,
};

beforeEach(() => {
  vi.resetModules();
  service.checkAndroidUpdate.mockReset().mockResolvedValue(current);
});

describe('background update state', () => {
  it('coalesces simultaneous launch and manual checks into one request', async () => {
    let resolve!: (result: UpdateCheck) => void;
    service.checkAndroidUpdate.mockReturnValue(
      new Promise<UpdateCheck>((done) => {
        resolve = done;
      }),
    );
    const { useAppUpdates } = await import('@/state/appUpdates');
    const first = useAppUpdates.getState().check();
    const second = useAppUpdates.getState().check(true);
    expect(first).toBe(second);
    expect(service.checkAndroidUpdate).toHaveBeenCalledTimes(1);
    resolve(current);
    await first;
    expect(useAppUpdates.getState().checking).toBe(false);
  });

  it('throttles automatic checks but permits an explicit manual check', async () => {
    const { useAppUpdates } = await import('@/state/appUpdates');
    await useAppUpdates.getState().check();
    await useAppUpdates.getState().check();
    expect(service.checkAndroidUpdate).toHaveBeenCalledTimes(1);
    await useAppUpdates.getState().check(true);
    expect(service.checkAndroidUpdate).toHaveBeenCalledTimes(2);
    useAppUpdates.setState({ checkedAt: Date.now() - 6 * 60 * 60 * 1000 });
    await useAppUpdates.getState().check();
    expect(service.checkAndroidUpdate).toHaveBeenCalledTimes(3);
  });

  it('handles an offline error without rejecting startup, and allows a retry', async () => {
    const { useAppUpdates } = await import('@/state/appUpdates');
    service.checkAndroidUpdate.mockRejectedValueOnce(new Error('offline'));
    await expect(useAppUpdates.getState().check()).resolves.toBeUndefined();
    expect(useAppUpdates.getState()).toMatchObject({
      error: 'offline',
      checking: false,
      result: null,
    });
    await useAppUpdates.getState().check();
    expect(service.checkAndroidUpdate).toHaveBeenCalledTimes(1);
    useAppUpdates.setState({ checkedAt: Date.now() - 60_000 });
    await useAppUpdates.getState().check();
    expect(service.checkAndroidUpdate).toHaveBeenCalledTimes(2);
    expect(useAppUpdates.getState()).toMatchObject({ error: null, result: current });
  });
});
