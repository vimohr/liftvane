/**
 * Live test against OpenRouter's free models. Opt-in only, because it uses the network and the
 * daily free-request quota:
 *
 *   OPENROUTER_API_KEY=... npm run test:live      (or put the key in .env.local)
 *
 * It only uses `openrouter/free`, which routes exclusively to free models, and checks afterwards
 * that the key's credit usage did not change.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { runCoachTurn } from '@/agent/agent';
import { fetchKeyInfo, OpenRouterProvider } from '@/agent/providers/openrouter';
import { createConversation } from '@/db/repositories/coach';
import { getSettings } from '@/db/repositories/settings';
import { loadDemoData } from '@/services/demoData';
import { AUTO_FREE_MODEL } from '@/types/settings';
import { createTestDatabase } from '../../fixtures';

function readKey(): string | null {
  if (process.env.LIVE_OPENROUTER !== '1') return null;
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY;
  const file = new URL('../../../.env.local', import.meta.url);
  if (!existsSync(file)) return null;
  return /^OPENROUTER_API_KEY=(.+)$/m.exec(readFileSync(file, 'utf8'))?.[1]?.trim() ?? null;
}

const apiKey = readKey();

async function usage(): Promise<{ credits: number | null; freeRequests: number | null }> {
  const response = await fetch('https://openrouter.ai/api/v1/credits', {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const body = (await response.json()) as { data?: { total_usage?: number } };
  const info = await fetchKeyInfo(apiKey!);
  return { credits: body.data?.total_usage ?? null, freeRequests: info.freeRequestsUsedToday };
}

const transcript: string[] = [];
const log = (...parts: unknown[]) => {
  const line = parts
    .map((part) => (typeof part === 'string' ? part : JSON.stringify(part)))
    .join(' ');
  transcript.push(line);
  console.info(line);
};

function saveTranscript(): void {
  const directory = new URL('../../../test-results/', import.meta.url);
  mkdirSync(directory, { recursive: true });
  writeFileSync(new URL('live-coach.md', directory), transcript.join('\n') + '\n');
}

describe.skipIf(!apiKey)('OpenRouter live (free models only)', () => {
  afterAll(saveTranscript);

  it('answers training questions with local tools and proposes a change without spending credits', async () => {
    const before = await usage();
    const db = await createTestDatabase();
    await loadDemoData(db);
    const settings = await getSettings(db);
    const provider = new OpenRouterProvider({
      apiKey: apiKey!,
      model: AUTO_FREE_MODEL,
      idleTimeoutMs: 90_000,
    });
    const conversationId = await createConversation(db, 'Live test');

    const report = await runCoachTurn({
      db,
      provider,
      settings,
      conversationId,
      userText: 'Should I increase my bench press today?',
    });
    log('\n--- Q1 model:', report.model);
    log(
      'tools:',
      report.trace.map(
        (entry) => `${entry.name}(${JSON.stringify(entry.arguments)}) ok=${entry.ok}`,
      ),
    );
    log('answer:\n' + report.text);
    expect(report.text.trim().length).toBeGreaterThan(20);
    expect(report.trace.length).toBeGreaterThan(0);

    const proposal = await runCoachTurn({
      db,
      provider,
      settings,
      conversationId,
      userText: 'Please propose raising my bench press target load by 2.5 kg in the program.',
    });
    log('\n--- Q2 model:', proposal.model);
    log(
      'tools:',
      proposal.trace.map((entry) => `${entry.name} ok=${entry.ok}: ${entry.summary}`),
    );
    log('proposals created:', proposal.proposalIds.length);
    log('answer:\n' + proposal.text);
    expect(proposal.text.trim().length).toBeGreaterThan(0);

    const after = await usage();
    log(
      '\ncredit usage before/after:',
      before.credits,
      after.credits,
      '| free requests today before/after:',
      before.freeRequests,
      after.freeRequests,
    );
    expect(after.credits).toBe(before.credits);
  }, 300_000);
});
