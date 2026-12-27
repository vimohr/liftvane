import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstallPromptEvent } from '@/state/webApp';

const items = new Map<string, string>();

async function load() {
  vi.resetModules();
  return import('@/state/webApp');
}

function promptEvent(outcome: 'accepted' | 'dismissed') {
  return Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(async () => {}),
    userChoice: Promise.resolve({ outcome }),
  }) as InstallPromptEvent & { prompt: ReturnType<typeof vi.fn> };
}

beforeEach(() => {
  items.clear();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('installing the web app', () => {
  it('replaces the browser prompt with the app’s own button', async () => {
    const { listenForInstallPrompt, useWebApp } = await load();
    listenForInstallPrompt();
    const event = promptEvent('accepted');
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await useWebApp.getState().install();
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(useWebApp.getState()).toMatchObject({ installPrompt: null, installHintDismissed: true });
  });

  it('keeps the hint after the user declines the prompt', async () => {
    const { useWebApp } = await load();
    useWebApp.setState({ installPrompt: promptEvent('dismissed') });
    await useWebApp.getState().install();
    expect(useWebApp.getState().installHintDismissed).toBe(false);
  });

  it('remembers a dismissed hint', async () => {
    (await load()).useWebApp.getState().dismissInstallHint();
    expect((await load()).useWebApp.getState().installHintDismissed).toBe(true);
  });

  it('starts without storage', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new DOMException('Denied', 'SecurityError');
      },
    });
    expect((await load()).useWebApp.getState().installHintDismissed).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });
});
