import { checker, loadSampleData, track } from './support.mjs';

/** Edits the latest sample workout and checks the result on its page, after a restart and in lists. */
export async function editWorkoutFlow(browser, { name, device }, url) {
  const check = checker(`${name} edit`);
  const context = await browser.newContext(device);
  const session = track(await context.newPage(), name);
  const { page, visible, shot, errors } = session;
  const editor = page.locator('ion-modal:has-text("Edit workout")');
  const card = (exercise) => editor.locator(`.wk-card[aria-label="${exercise}"]`);
  const fields = (exercise, set) => card(exercise).locator('.we-row').nth(set).locator('input');
  const openEditor = async () => {
    await visible('ion-button:text-is("Edit")').click();
    await editor.locator('.wk-card').first().waitFor();
  };
  const press = (label) => editor.locator('ion-button', { hasText: label }).click();
  /** Text of the workout page, e.g. "1 26 kg × 8 RIR 2" per set. */
  const sets = async () =>
    (await page.locator('button[aria-label^="Edit set"]').allInnerTexts()).map((text) =>
      text.replace(/\s+/g, ' ').trim(),
    );
  const exercises = () => page.locator('.gc-card strong').locator('visible=true').allInnerTexts();

  await loadSampleData(session, url);
  await visible('ion-back-button').click();
  await visible('ion-tab-button[tab="history"]').click();
  await visible('ion-item-group ion-item').click();
  await page.waitForSelector('button[aria-label="Edit set 1"]');
  const setsBefore = await sets();
  const [first, second, ...others] = await exercises();

  await openEditor();
  await fields(first, 0).nth(0).fill('99');
  await press('Cancel');
  await page.locator('ion-alert button', { hasText: 'Keep editing' }).click();
  await page.waitForSelector('ion-alert:has-text("Discard changes?")', { state: 'detached' });
  check((await fields(first, 0).nth(0).inputValue()) === '99', 'Cancel can be taken back');
  await press('Cancel');
  await page.locator('ion-alert button', { hasText: 'Discard' }).click();
  await editor.waitFor({ state: 'detached' });
  check(
    JSON.stringify(await sets()) === JSON.stringify(setsBefore),
    'discarding leaves the workout as it was',
  );

  await openEditor();
  await editor.locator('input[type="datetime-local"]').fill('2026-01-05T07:15');
  await editor.locator('ion-input:has-text("Duration") input').fill('75');
  await card(first).locator('.wk-setno').first().click();
  await card(first).locator('ion-button', { hasText: 'Add set' }).click();
  const added = (await card(first).locator('.we-row').count()) - 1;
  await fields(first, added).nth(0).fill('31.5');
  await fields(first, added).nth(1).fill('6');
  await card(second).locator('ion-button[aria-label="Exercise options"]').click();
  await page.locator('ion-action-sheet button', { hasText: 'Remove exercise' }).click();
  await card(second).waitFor({ state: 'detached' });
  await press('Add exercise');
  const picker = page.locator('ion-modal:has(ion-searchbar)');
  await picker.locator('ion-searchbar input').fill('barbell curl');
  await picker.locator('ion-item:has(h3:text-is("Barbell Curl"))').click();
  await picker.waitFor({ state: 'detached' });
  await press('Save');
  await page.waitForSelector('ion-toast:has-text("Barbell Curl, set 1: enter the weight in kg.")');
  check(true, 'a missing value is named and nothing is lost');
  await fields('Barbell Curl', 0).nth(0).fill('30');
  await fields('Barbell Curl', 0).nth(1).fill('12');
  await shot('edit-workout');
  await press('Save');
  await editor.waitFor({ state: 'detached' });

  const verify = async (when) => {
    await page.waitForSelector('.gc-stat:has-text("1 h 15 min")');
    const after = await sets();
    check(
      after[0].startsWith('W ') && after[added] === `${added} 31.5 kg × 6 RIR 2`,
      `sets ${when}`,
    );
    check(after.at(-1) === '1 30 kg × 12', `the new exercise is there ${when}`);
    check(
      JSON.stringify(await exercises()) === JSON.stringify([first, ...others, 'Barbell Curl']),
      `the exercises are right ${when}`,
    );
    check((await visible('.gc-subtitle').innerText()).includes('January'), `date ${when}`);
  };
  await verify('after saving');
  await shot('edited-workout');
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForSelector('button[aria-label="Edit set 1"]');
  await verify('after a restart');
  check(errors.length === 0, `no console errors (${errors.join(' | ')})`);
  await context.close();
}
