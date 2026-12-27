import { registerSW } from 'virtual:pwa-register';
import { useWebApp } from '@/state/webApp';

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** Installed apps are resumed rather than reloaded, so the browser itself rarely checks. */
function checkForUpdatesOnResume(registration: ServiceWorkerRegistration): void {
  let checkedAt = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine) return;
    if (Date.now() - checkedAt < UPDATE_CHECK_INTERVAL_MS) return;
    checkedAt = Date.now();
    registration
      .update()
      .catch((error: unknown) => console.warn('Could not check for a new version', error));
  });
}

/**
 * Caches the app for offline use. A new version waits until the user accepts it or closes the
 * app, so a reload never interrupts a workout.
 */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  const activateUpdate = registerSW({
    onNeedRefresh: () => useWebApp.setState({ activateUpdate }),
    onOfflineReady: () => useWebApp.setState({ offlineReady: true }),
    // A window that handed over the database would take it back by reloading.
    onNeedReload: () => {
      if (!useWebApp.getState().handedOver) window.location.reload();
    },
    onRegisteredSW: (_url, registration) => {
      if (registration) checkForUpdatesOnResume(registration);
    },
    onRegisterError: (error: unknown) => console.error('Service worker registration failed', error),
  });
}
