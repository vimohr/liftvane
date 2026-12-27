import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { checker, loadSampleData, OUT, serve, track } from './support.mjs';

const DIST = new URL('../../dist/', import.meta.url).pathname;
const VERSION_MARK = '<meta name="e2e-version" content="2" />';

/** Changes index.html and its precache revision, as deploying a new version would. */
function deployNewVersion(site) {
  const html = readFileSync(`${site}/index.html`, 'utf8');
  writeFileSync(`${site}/index.html`, html.replace('</head>', `${VERSION_MARK}</head>`));
  const worker = readFileSync(`${site}/sw.js`, 'utf8');
  const updated = worker.replace(/(url:"index\.html",revision:")[^"]+/, '$1e2e-version-2');
  if (updated === worker) throw new Error('index.html was not found in the precache list');
  writeFileSync(`${site}/sw.js`, updated);
}

async function checkInstallability(page, context, url, check) {
  const cdp = await context.newCDPSession(page);
  const manifest = await cdp.send('Page.getAppManifest');
  check(manifest.errors.length === 0, 'the manifest has no errors');
  const { appId } = await cdp.send('Page.getAppId');
  check(appId === new URL('/liftvane', url).href, `the app identity is its own (${appId})`);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Incognito-like test contexts can never install; any other entry is a real problem.
  const blocking = installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito');
  check(blocking.length === 0, `Chromium can install the app (${JSON.stringify(blocking)})`);
}

/** Installability, updates, two open windows and offline use, with the real service worker. */
export async function webAppFlow(browser, { name, device }) {
  const label = `${name} web app`;
  const check = checker(label);
  const site = `${OUT}site-${name}`;
  rmSync(site, { recursive: true, force: true });
  cpSync(DIST, site, { recursive: true });
  const server = await serve(site);
  const context = await browser.newContext(device);
  try {
    const first = track(await context.newPage(), label.replaceAll(' ', '-'));
    await first.page.goto(server.url);
    await first.page.waitForSelector('text=Ready to work offline', { timeout: 30_000 });
    check(true, 'the service worker cached the app');
    if (name === 'android') await checkInstallability(first.page, context, server.url, check);
    else {
      check(await first.visible('text=Add to Home Screen').isVisible(), 'iOS install steps shown');
      await first.shot('install-hint');
      await first.visible('ion-button:has-text("Dismiss")').click();
      await first.page.waitForSelector('text=Install as an app', { state: 'detached' });
    }
    await loadSampleData(first, server.url);

    deployNewVersion(site);
    await first.page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration.update();
    });
    await first.page.waitForSelector('text=A new version of Liftvane is ready');
    await first.shot('update');
    await first.page.locator('ion-toast button', { hasText: 'Update' }).click();
    await first.page.waitForSelector('meta[name="e2e-version"]', { state: 'attached' });
    check(true, 'the new version starts after the user accepts it');

    const second = track(await context.newPage(), label.replaceAll(' ', '-'));
    await second.page.goto(`${server.url}#/tabs/history`);
    await second.page.waitForSelector('ion-item-group ion-item');
    await first.page.waitForSelector('text=Liftvane is open in another window');
    check(true, 'a second window takes over with all data');
    await first.shot('open-elsewhere');
    await second.visible('ion-tab-button[tab="today"]').click();
    await second.visible('ion-button:has-text("Start")').click();
    await second.page.waitForSelector('.wk-card');
    await first.page.locator('ion-button', { hasText: 'Use it here' }).click();
    await first.page.goto(`${server.url}#/tabs/today`);
    await first.page.waitForSelector('text=Workout in progress');
    await second.page.waitForSelector('text=Liftvane is open in another window');
    check(true, 'the first window takes over again, including the workout just started');
    await second.page.close();

    await server.close();
    await first.page.goto(`${server.url}#/tabs/history`);
    await first.page.reload();
    await first.page.waitForSelector('ion-item-group ion-item');
    check(true, 'the app and its data load with the server switched off');
    await first.shot('offline');
    const errors = [...first.errors, ...second.errors];
    check(errors.length === 0, `no console errors (${errors.join(' | ')})`);
  } finally {
    await context.close();
    await server.close();
    rmSync(site, { recursive: true, force: true });
  }
}
