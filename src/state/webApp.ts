import { create } from 'zustand';

/** Chromium's install prompt event; not part of the standard DOM typings. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface WebAppState {
  /** Set while Chromium offers to install the app. */
  installPrompt: InstallPromptEvent | null;
  installHintDismissed: boolean;
  offlineReady: boolean;
  /** Set when a new version has been downloaded; switches to it and reloads. */
  activateUpdate: (() => Promise<void>) | null;
  /** Another window took over the database, so this one must stay closed. */
  handedOver: boolean;
  /** The last background save failed; changes exist only in memory. */
  saveFailed: boolean;
  dismissInstallHint: () => void;
  install: () => Promise<void>;
}

// Prefixed because every app hosted on the same origin shares one localStorage.
const DISMISSED_KEY = 'liftvane.installHintDismissed';

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1';
  } catch (error) {
    // Without storage the hint only shows again on the next visit.
    console.warn('Could not read the install hint state', error);
    return false;
  }
}

/** State of the installable web app; unused on the native platforms. */
export const useWebApp = create<WebAppState>((set, get) => ({
  installPrompt: null,
  installHintDismissed: readDismissed(),
  offlineReady: false,
  activateUpdate: null,
  handedOver: false,
  saveFailed: false,
  dismissInstallHint: () => {
    set({ installHintDismissed: true });
    try {
      localStorage.setItem(DISMISSED_KEY, '1');
    } catch (error) {
      console.warn('Could not remember the dismissed install hint', error);
    }
  },
  install: async () => {
    const { installPrompt, dismissInstallHint } = get();
    if (!installPrompt) return;
    // The browser accepts each prompt event only once.
    set({ installPrompt: null });
    await installPrompt.prompt();
    if ((await installPrompt.userChoice).outcome === 'accepted') dismissInstallHint();
  },
}));

/** Must run before the first render: Chromium fires the event once, early in the page load. */
export function listenForInstallPrompt(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    useWebApp.setState({ installPrompt: event as InstallPromptEvent });
  });
  window.addEventListener('appinstalled', () => {
    useWebApp.setState({ installPrompt: null });
    useWebApp.getState().dismissInstallHint();
  });
}
