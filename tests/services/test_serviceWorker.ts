import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegisterSWOptions } from 'vite-plugin-pwa/types';

const pwa = vi.hoisted(() => ({
  options: null as RegisterSWOptions | null,
  activate: vi.fn(async () => {}),
}));
vi.mock('virtual:pwa-register', () => ({
  registerSW: (options: RegisterSWOptions) => {
    pwa.options = options;
    return pwa.activate;
  },
}));

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
const reload = vi.fn();
let online = true;

async function register() {
  vi.resetModules();
  const { useWebApp } = await import('@/state/webApp');
  const { registerServiceWorker } = await import('@/services/serviceWorker');
  registerServiceWorker();
  return useWebApp;
}

beforeEach(() => {
  vi.useFakeTimers();
  reload.mockReset();
  pwa.options = null;
  online = true;
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', { location: { reload } });
  vi.stubGlobal('navigator', {
    serviceWorker: {},
    get onLine() {
      return online;
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('registerServiceWorker', () => {
  it('does nothing without service worker support', async () => {
    vi.stubGlobal('navigator', {});
    await register();
    expect(pwa.options).toBeNull();
  });

  it('offers a new version instead of activating it', async () => {
    const webApp = await register();
    pwa.options!.onNeedRefresh!();
    expect(pwa.activate).not.toHaveBeenCalled();
    await webApp.getState().activateUpdate!();
    expect(pwa.activate).toHaveBeenCalledOnce();
  });

  it('reloads into the new version unless another window owns the database', async () => {
    const webApp = await register();
    webApp.setState({ handedOver: true });
    pwa.options!.onNeedReload!();
    expect(reload).not.toHaveBeenCalled();
    webApp.setState({ handedOver: false });
    pwa.options!.onNeedReload!();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('checks for a new version when resumed, at most once an hour and only online', async () => {
    await register();
    const update = vi.fn(async () => {});
    pwa.options!.onRegisteredSW!('sw.js', { update } as unknown as ServiceWorkerRegistration);
    const resume = () => page.dispatchEvent(new Event('visibilitychange'));
    resume();
    expect(update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(61 * 60 * 1000);
    online = false;
    resume();
    expect(update).not.toHaveBeenCalled();
    online = true;
    resume();
    resume();
    expect(update).toHaveBeenCalledOnce();
  });
});
