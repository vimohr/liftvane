/**
 * Browser smoke test of the main flows, run against the production web build.
 *
 *   npx playwright install chromium   # once
 *   npm run e2e
 *
 * 1. Load sample data, log a workout, finish it and check the summary.
 * 2. Ask the coach about the bench press with OpenRouter mocked: the model calls local tools,
 *    proposes a new target, and accepting it updates the program.
 * Screenshots go to test-results/e2e/. Exits non-zero on the first failed check.
 */
import { mkdirSync } from 'node:fs';
import { chromium, devices } from 'playwright';
import { preview } from 'vite';

const OUT = new URL('../../test-results/e2e/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const server = await preview({ preview: { port: 4173, strictPort: false }, logLevel: 'warn' });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch();
let failed = false;

function check(condition, message) {
  if (!condition) throw new Error(`Check failed: ${message}`);
  console.log(`  ok  ${message}`);
}

async function newPage() {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  const visible = (selector) => page.locator(selector).locator('visible=true').first();
  const shot = (name) => page.screenshot({ path: `${OUT}${name}.png` });
  return { page, errors, visible, shot };
}

async function loadSampleData({ page, visible }) {
  await page.goto(base);
  await page.waitForSelector('ion-tab-button');
  await visible('ion-button[aria-label="Settings"]').click();
  await visible('text=Try with sample data').click();
  await page.waitForSelector('text=Sample data added', { timeout: 60_000 });
}

async function workoutFlow() {
  console.log('Workout flow');
  const session = await newPage();
  const { page, visible, shot, errors } = session;
  await loadSampleData(session);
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
  check(true, 'rest timer started');
  await shot('workout');
  await visible('ion-button:has-text("Finish")').click();
  await page.locator('ion-alert button', { hasText: /^Finish$/i }).click();
  await page.waitForSelector('text=Workout complete');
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

async function coachFlow() {
  console.log('Coach flow (OpenRouter mocked)');
  const session = await newPage();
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

  await loadSampleData(session);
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

try {
  await workoutFlow();
  await coachFlow();
  console.log(`Smoke test passed. Screenshots: ${OUT}`);
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
process.exit(failed ? 1 : 0);
