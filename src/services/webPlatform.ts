/** Whether the page runs as an installed app rather than in a browser tab. */
export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    // Safari on iOS before the display-mode query was supported there.
    (navigator as { standalone?: boolean }).standalone === true
  );
}

/** iPadOS identifies itself as a Mac; only its touch points tell them apart. */
export function isIos(): boolean {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * Asks the browser not to evict the database under storage pressure. Only asked once installed,
 * because browsers grant it to installed apps and may show a prompt for ordinary pages.
 */
export async function requestPersistentStorage(): Promise<void> {
  if (!isStandalone() || !navigator.storage?.persist) return;
  if (!(await navigator.storage.persist())) {
    console.warn('The browser did not grant persistent storage');
  }
}
