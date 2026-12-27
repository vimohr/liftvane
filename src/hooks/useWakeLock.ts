import { useEffect } from 'react';

/** Keeps the screen on while `active`, where the browser supports it. */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let disposed = false;
    const release = (lock: WakeLockSentinel) =>
      lock.release().catch((error: unknown) => console.warn('Could not release the lock', error));
    const acquire = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(
        (lock) => {
          if (disposed) void release(lock);
          else sentinel = lock;
        },
        // Refused in battery saver mode, for example; the screen then turns off as usual.
        (error: unknown) => console.warn('Could not keep the screen on', error),
      );
    };
    acquire();
    // The browser drops the lock whenever the page is hidden.
    document.addEventListener('visibilitychange', acquire);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', acquire);
      if (sentinel) void release(sentinel);
    };
  }, [active]);
}
