import { readFileSync } from 'node:fs';
import { checker, loadSampleData, track } from './support.mjs';

const DAY_MS = 86_400_000;

/** Tests cannot operate the iOS share sheet, so it hands the file over as a download instead. */
function stubShareSheet() {
  navigator.canShare = () => true;
  navigator.share = async ({ files: [file] }) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
  };
}

export async function backupFlow(browser, { name, device }, url) {
  const check = checker(`${name} backup`);
  const context = await browser.newContext({ ...device, acceptDownloads: true });
  const session = track(await context.newPage(), name);
  const { page, visible, shot, errors } = session;
  if (name === 'iphone') await page.addInitScript(stubShareSheet);
  // The reminder stays in the page while closed, so only visible alerts count.
  const alerts = page.locator('ion-alert').locator('visible=true');
  const historyRows = async () => {
    await visible('ion-tab-button[tab="history"]').click();
    await page.waitForSelector('ion-item-group ion-item');
    return page.locator('ion-item-group ion-item').allInnerTexts();
  };
  const openSettings = async () => {
    await visible('ion-tab-button[tab="today"]').click();
    await visible('ion-button[aria-label="Settings"]').click();
  };

  await loadSampleData(session, url);
  await visible('ion-back-button').click();
  const before = await historyRows();
  check((await alerts.count()) === 0, 'no reminder on the first day');

  await page.clock.install({ time: Date.now() + 7 * DAY_MS });
  await page.reload();
  await page.waitForSelector('ion-alert:has-text("Back up your workouts?")');
  await shot('backup-reminder');
  const download = page.waitForEvent('download');
  await page.locator('ion-alert button', { hasText: 'Back up now' }).click();
  const file = await (await download).path();
  const backup = JSON.parse(readFileSync(file, 'utf8'));
  check(backup.tables.workouts.length > 20, 'the weekly reminder creates a backup file');
  await page.waitForSelector('text=Backup created.');

  await page.reload();
  await page.waitForSelector('ion-tab-button');
  await openSettings();
  await page.waitForSelector('ion-item:has-text("Last backup: Today")');
  check((await alerts.count()) === 0, 'the reminder does not come back');
  await visible('ion-select:has-text("Backup reminder")').click();
  await page.locator('ion-alert button', { hasText: 'Every 2 weeks' }).click();
  await page.locator('ion-alert button', { hasText: /^OK$/i }).click();
  await alerts.waitFor({ state: 'hidden' });
  await visible('ion-select:has-text("Backup reminder")').scrollIntoViewIfNeeded();
  await shot('backup-settings');

  await visible('ion-item:has-text("Delete all data")').click();
  await page.locator('ion-alert button', { hasText: 'Delete everything' }).click();
  await page.waitForSelector('text=All data deleted.');
  // Ionic ignores a new dialog or toast until the previous one is gone.
  for (const overlay of ['ion-alert:has-text("Delete all data?")', 'text=All data deleted.']) {
    await page.waitForSelector(overlay, { state: 'detached' });
  }
  await page.waitForSelector('ion-item:has-text("Last backup: none yet")');
  const chooser = page.waitForEvent('filechooser');
  await visible('ion-item:has-text("Restore backup")').click();
  await (
    await chooser
  ).setFiles({
    name: 'liftvane-backup.json',
    mimeType: 'application/json',
    buffer: readFileSync(file),
  });
  await page.locator('ion-alert button', { hasText: /^Restore$/i }).click();
  await page.waitForSelector('text=Backup restored.');
  await visible('ion-back-button').click();
  const after = await historyRows();
  check(
    JSON.stringify(after) === JSON.stringify(before),
    `all ${after.length} workouts are back after deleting and restoring`,
  );
  check(errors.length === 0, `no console errors (${errors.join(' | ')})`);
  await context.close();
}
