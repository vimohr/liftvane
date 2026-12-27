import { chromium, devices, webkit } from 'playwright';
import { preview } from 'vite';

export const OUT = new URL('../../test-results/e2e/', import.meta.url).pathname;

export const PROFILES = [
  {
    name: 'android',
    engine: chromium,
    // The default headless shell cannot report the identity or installability of a web app.
    launch: { channel: 'chromium' },
    device: devices['Pixel 7'],
  },
  { name: 'iphone', engine: webkit, device: devices['iPhone 15'] },
];

/** Serves a build under a sub-path, as GitHub Pages does. */
export async function serve(outDir) {
  const server = await preview({
    base: '/liftvane/',
    build: outDir ? { outDir } : undefined,
    preview: { port: 4173, strictPort: false },
    logLevel: 'warn',
  });
  return {
    url: server.resolvedUrls.local[0],
    close: () =>
      new Promise((resolve) => {
        server.httpServer.close(resolve);
        server.httpServer.closeAllConnections();
      }),
  };
}

/** Collects the console errors of a page and offers shortcuts for the visible Ionic page. */
export function track(page, label) {
  const errors = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  return {
    page,
    errors,
    visible: (selector) => page.locator(selector).locator('visible=true').first(),
    shot: (name) => page.screenshot({ path: `${OUT}${label}-${name}.png` }),
  };
}

export function checker(label) {
  return (condition, message) => {
    if (!condition) throw new Error(`Check failed (${label}): ${message}`);
    console.log(`  ok  ${label}: ${message}`);
  };
}

export async function loadSampleData({ page, visible }, url) {
  await page.goto(url);
  await page.waitForSelector('ion-tab-button');
  await visible('ion-button[aria-label="Settings"]').click();
  await visible('text=Try with sample data').click();
  await page.waitForSelector('text=Sample data added', { timeout: 60_000 });
}
