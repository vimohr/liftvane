import { useEffect } from 'react';

/**
 * Scrolls the focused text field to the middle of its scroll area when it lies outside the visible
 * part, which ends above the keyboard and above any page footer.
 */
export function revealFocusedField(): void {
  const field = document.activeElement;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  const rect = field.getBoundingClientRect();
  const area = field.closest('ion-content')?.getBoundingClientRect();
  const top = Math.max(area?.top ?? 0, 0);
  const bottom = Math.min(
    area?.bottom ?? Infinity,
    window.visualViewport?.height ?? window.innerHeight,
  );
  if (rect.top >= top && rect.bottom <= bottom) return;
  field.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/** Lets the platform finish its own scrolling first, which would cancel a smooth scroll started earlier. */
const REVEAL_DELAY_MS = 150;

/**
 * Keeps the focused field visible when the web view shrinks, which is how the keyboard opens on
 * both platforms. WebKit on iOS does not scroll the field back into view, Chrome on Android can
 * stop a few pixels short, and the Capacitor keyboard plugin resizes the view on iOS only after
 * its keyboard events have fired.
 */
export function useRevealFocusedField(): void {
  useEffect(() => {
    let height = window.innerHeight;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onResize = () => {
      if (window.innerHeight < height) {
        clearTimeout(timer);
        timer = setTimeout(revealFocusedField, REVEAL_DELAY_MS);
      }
      height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, []);
}
