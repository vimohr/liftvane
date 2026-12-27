import { afterEach, describe, expect, it, vi } from 'vitest';
import { isIos, isStandalone, requestPersistentStorage } from '@/services/webPlatform';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1';
const PIXEL =
  'Mozilla/5.0 (Linux; Android 16; Pixel 7) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36';

function stubBrowser(navigator: object, { standalone = false } = {}) {
  vi.stubGlobal('navigator', navigator);
  vi.stubGlobal('window', { matchMedia: () => ({ matches: standalone }) });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isIos', () => {
  it('recognizes iPhones and iPads that identify as a Mac', () => {
    stubBrowser({ userAgent: IPHONE, platform: 'iPhone', maxTouchPoints: 5 });
    expect(isIos()).toBe(true);
    stubBrowser({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 });
    expect(isIos()).toBe(true);
  });

  it('excludes Macs and Android phones', () => {
    stubBrowser({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 0 });
    expect(isIos()).toBe(false);
    stubBrowser({ userAgent: PIXEL, platform: 'Linux armv81', maxTouchPoints: 5 });
    expect(isIos()).toBe(false);
  });
});

describe('isStandalone', () => {
  it('uses the display mode or the older Safari property', () => {
    stubBrowser({});
    expect(isStandalone()).toBe(false);
    stubBrowser({ standalone: true });
    expect(isStandalone()).toBe(true);
    stubBrowser({}, { standalone: true });
    expect(isStandalone()).toBe(true);
  });
});

describe('requestPersistentStorage', () => {
  it('asks only once the app is installed', async () => {
    const persist = vi.fn(async () => true);
    stubBrowser({ storage: { persist } });
    await requestPersistentStorage();
    expect(persist).not.toHaveBeenCalled();
    stubBrowser({ storage: { persist } }, { standalone: true });
    await requestPersistentStorage();
    expect(persist).toHaveBeenCalledOnce();
  });
});
