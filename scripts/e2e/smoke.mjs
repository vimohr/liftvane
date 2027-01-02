/**
 * Browser smoke test of the main flows, run against the production web build in Chromium with an
 * Android profile and in WebKit with an iPhone profile.
 *
 *   npx playwright install chromium webkit   # once
 *   npm run e2e
 *
 * 1. Load sample data, log a workout, finish it and check the summary.
 * 2. Ask the coach about the bench press with OpenRouter mocked: the model calls local tools,
 *    proposes a new target, and accepting it updates the program.
 * 3. Install, update and use the web app offline and in two windows (webApp.mjs).
 * 4. Follow the weekly backup reminder, delete all data and restore it from that file (backup.mjs).
 * 5. Edit a finished workout: times, sets and exercises (editWorkout.mjs).
 * Screenshots go to test-results/e2e/. Exits non-zero if any flow fails.
 */
import { mkdirSync } from 'node:fs';
import { backupFlow } from './backup.mjs';
import { editWorkoutFlow } from './editWorkout.mjs';
import { checker, loadSampleData, OUT, PROFILES, serve, track } from './support.mjs';
import { webAppFlow } from './webApp.mjs';

mkdirSync(OUT, { recursive: true });

async function newSession(browser, device, label) {
  // The service worker does not control a page before its first reload, so the coach flow can
  // still intercept requests.
  const context = await browser.newContext(device);
  return track(await context.newPage(), label);
}

async function workoutFlow(browser, { name, device }, url) {
  const check = checker(`${name} workout`);
  const session = await newSession(browser, device, name);
  const { page, visible, shot, errors } = session;
  await page.addInitScript(() => {
    window.wakeLocks = { requested: 0, released: 0 };
    const request = async () => {
      window.wakeLocks.requested += 1;
      return { release: async () => void (window.wakeLocks.released += 1) };
    };
    Object.defineProperty(navigator, 'wakeLock', { value: { request } });
  });
  await loadSampleData(session, url);
  await page.goBack();
  await visible('ion-button:has-text("Start")').click();
  await page.waitForSelector('.wk-card');
  const firstCard = visible('.wk-card');
  const checks = firstCard.locator('.wk-check');
  for (let index = 0; index < (await checks.count()); index += 1) await checks.nth(index).click();
  check(
    (await firstCard.locator('.wk-row.done').count()) === (await checks.count()),
    'all sets of the first exercise completed',
  );
  await page.waitForSelector('.wk-rest');
  const wakeLocks = () => page.evaluate(() => window.wakeLocks);
  check((await wakeLocks()).requested === 1, 'rest timer started and keeps the screen on');
  await shot('workout');
  await visible('ion-button:has-text("Finish")').click();
  await page.locator('ion-alert button', { hasText: /^Finish$/i }).click();
  await page.waitForSelector('text=Workout complete');
  check((await wakeLocks()).released === 1, 'the screen may turn off again after the workout');
  await shot('summary');
  await visible('ion-modal ion-footer ion-button').click();
  await visible('ion-tab-button[tab="history"]').click();
  await page.waitForSelector('ion-item-divider');
  check(
    (await page.locator('ion-item-group ion-item').count()) > 20,
    'history lists the sample workouts and the new one',
  );
  check(errors.length === 0, `no console errors (${errors.join(' | ')})`);
  await page.context().close();
}

const sse = (events) =>
  events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n';

async function coachFlow(browser, { name, device }, url) {
  const check = checker(`${name} coach`);
  const session = await newSession(browser, device, name);
  const { page, visible, shot, errors } = session;
  const requests = [];
  await page.route('https://openrouter.ai/api/v1/chat/completions', async (route) => {
    const body = JSON.parse(route.request().postData());
    requests.push(body);
    const headers = { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' };
    if (requests.length === 1) {
      return route.fulfill({
        headers,
        body: sse([
          {
            model: 'mock/model',
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'c1',
                      function: {
                        name: 'get_exercise_report',
                        arguments: '{"exercise":"bench press"}',
                      },
                    },
                  ],
                },
              },
            ],
          },
        ]),
      });
    }
    if (requests.length === 2) {
      const slot = JSON.parse(body.messages.at(-1).content).programSlots[0];
      const args = {
        programExerciseId: slot.programExerciseId,
        targetLoad: slot.targetLoad + 2.5,
        reason: 'Ready for a small step.',
      };
      return route.fulfill({
        headers,
        body: sse([
          {
            model: 'mock/model',
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'c2',
                      function: { name: 'propose_program_change', arguments: JSON.stringify(args) },
                    },
                  ],
                },
              },
            ],
          },
        ]),
      });
    }
    return route.fulfill({
      headers,
      body: sse([
        {
          model: 'mock/model',
          choices: [{ delta: { content: 'I proposed a **2.5 kg** increase.' } }],
        },
      ]),
    });
  });

  await loadSampleData(session, url);
  await visible('ion-toggle:has-text("Enable AI coach")').click();
  await visible('input[type="password"]').fill('sk-or-v1-mock');
  await visible('ion-button:has-text("Save")').click();
  await page.waitForSelector('text=API key saved');
  await page.goBack();
  await visible('ion-tab-button[tab="coach"]').click();
  await visible('ion-button:has-text("New conversation")').click();
  await visible('.ch-suggestions button').click();
  await page.waitForSelector('.ch-proposal', { timeout: 30_000 });
  check(requests.length === 3, 'three model requests (report, proposal, answer)');
  check(
    requests[0].tools.length >= 10 && requests[0].tool_choice === 'auto',
    'tools offered on the first request',
  );
  check(
    !JSON.stringify(requests[0].messages).includes('bench-press'),
    'no training data in the first request',
  );
  await shot('coach');
  await visible('.ch-proposal ion-button:has-text("Accept")').click();
  await page.waitForSelector('text=Program updated');
  await visible('ion-tab-button[tab="program"]').click();
  await visible('ion-item:has-text("Upper A")').click();
  await page.waitForTimeout(600);
  const benchText = await visible('ion-reorder-group ion-item').innerText();
  check(
    /75 kg/.test(benchText),
    `accepted proposal changed the bench target (${benchText.replace(/\n/g, ' ')})`,
  );
  await shot('program-after-accept');
  check(errors.length === 0, `no console errors (${errors.join(' | ')})`);
  await page.context().close();
}

const server = await serve();
const results = await Promise.all(
  PROFILES.map(async (profile) => {
    const browser = await profile.engine.launch(profile.launch);
    try {
      return await Promise.allSettled([
        workoutFlow(browser, profile, server.url),
        coachFlow(browser, profile, server.url),
        webAppFlow(browser, profile),
        backupFlow(browser, profile, server.url),
        editWorkoutFlow(browser, profile, server.url),
      ]);
    } finally {
      await browser.close();
    }
  }),
);
await server.close();

const failures = results.flat().filter((result) => result.status === 'rejected');
for (const { reason } of failures) console.error(reason);
if (failures.length === 0) console.log(`Smoke test passed. Screenshots: ${OUT}`);
process.exit(failures.length === 0 ? 0 : 1);
