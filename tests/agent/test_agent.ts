import { describe, expect, it } from 'vitest';
import {
  AgentError,
  CHAT_ONLY_NOTICE,
  MAX_AGENT_STEPS,
  runCoachTurn,
  type CoachEvent,
} from '@/agent/agent';
import { acceptProposal, rejectProposal } from '@/agent/proposals';
import { ProviderError } from '@/agent/providers/provider';
import { listMessages, listProposals } from '@/db/repositories/coach';
import { getActiveProgramDetail, getProgramExercise } from '@/db/repositories/programs';
import { T0 } from '../fixtures';
import { call, coachFixture, ScriptedProvider } from './helpers';

const clock = () => T0;

describe('runCoachTurn', () => {
  it('answers a bench question from local tool results (IDEA integration flow)', async () => {
    const { db, conversationId, context } = await coachFixture();
    const provider = new ScriptedProvider([
      {
        toolCalls: [call('get_exercise_report', { exercise: 'bench press' })],
        finishReason: 'tool_calls',
      },
      (request) => {
        const toolMessage = request.messages.at(-1)!;
        const report = JSON.parse(toolMessage.content!) as {
          exercise: string;
          programSlots: { action: string }[];
        };
        return {
          text: `Report for ${report.exercise}: ${report.programSlots[0]!.action}.`,
          model: 'qwen/qwen3.8-27b:free',
        };
      },
    ]);
    const events: CoachEvent[] = [];
    const result = await runCoachTurn({
      db,
      provider,
      settings: context.settings,
      conversationId,
      userText: 'Should I increase my bench today?',
      now: clock,
      onEvent: (event) => events.push(event),
    });

    expect(result.text).toMatch(/^Report for Bench Press: (increase_load|hold|deload)\.$/);
    expect(result.model).toBe('qwen/qwen3.8-27b:free');
    expect(result.trace).toEqual([
      expect.objectContaining({ name: 'get_exercise_report', ok: true }),
    ]);

    const [first, second] = provider.requests;
    expect(first!.messages[0]!.role).toBe('system');
    expect(first!.messages[0]!.content).toContain('Today is Wednesday, 2026-09-23');
    expect(first!.messages.at(-1)).toEqual({
      role: 'user',
      content: 'Should I increase my bench today?',
    });
    expect(first!.tools?.map((tool) => tool.name)).toContain('get_exercise_report');
    expect(first!.toolChoice).toBe('auto');
    expect(second!.messages.at(-2)).toMatchObject({
      role: 'assistant',
      toolCalls: [{ name: 'get_exercise_report' }],
    });
    const callId = second!.messages.at(-2)!.toolCalls![0]!.id;
    expect(second!.messages.at(-1)).toMatchObject({ role: 'tool', toolCallId: callId });

    const messages = await listMessages(db, conversationId);
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(messages[1]!.trace?.[0]?.name).toBe('get_exercise_report');
    expect(events.map((event) => event.type)).toEqual([
      'step',
      'tool_start',
      'tool_end',
      'step',
      'text',
    ]);
  });

  it('proposes a change that only applies after approval, and rejection leaves data unchanged', async () => {
    const { db, conversationId, context } = await coachFixture();
    const slot = (await getActiveProgramDetail(db))!.days[0]!.exercises[0]!;
    const proposeStep = (targetLoad: number) => ({
      toolCalls: [
        call('propose_program_change', {
          programExerciseId: slot.id,
          targetLoad,
          reason: 'You hit 8 reps on all sets twice.',
        }),
      ],
    });
    const provider = new ScriptedProvider([
      proposeStep(slot.targetWeight! + 2.5),
      { text: 'I suggest 2.5 kg more. Accept below if you agree.' },
      proposeStep(slot.targetWeight! + 5),
      { text: 'Proposed again.' },
    ]);

    const accepted = await runCoachTurn({
      db,
      provider,
      settings: context.settings,
      conversationId,
      userText: 'Increase bench?',
      now: clock,
    });
    expect(accepted.proposalIds).toHaveLength(1);
    const [proposal] = await listProposals(db, conversationId);
    expect(proposal).toMatchObject({ status: 'pending', messageId: accepted.messageId });
    expect((await getProgramExercise(db, slot.id)).targetWeight).toBe(slot.targetWeight);

    await acceptProposal(db, proposal!.id);
    expect((await getProgramExercise(db, slot.id)).targetWeight).toBe(slot.targetWeight! + 2.5);

    const rejected = await runCoachTurn({
      db,
      provider,
      settings: context.settings,
      conversationId,
      userText: 'And again?',
      now: clock,
    });
    expect(rejected.proposalIds).toHaveLength(1);
    await rejectProposal(db, rejected.proposalIds[0]!);
    expect((await getProgramExercise(db, slot.id)).targetWeight).toBe(slot.targetWeight! + 2.5);
  });

  it('returns validation errors to the model so it can recover', async () => {
    const { db, conversationId, context } = await coachFixture();
    const provider = new ScriptedProvider([
      {
        toolCalls: [
          call('get_exercise_history', '{"exercise": '),
          call('get_exercise_history', { sessions: 3 }),
          call('drop_database', {}),
        ],
      },
      { text: 'Recovered.' },
    ]);
    const result = await runCoachTurn({
      db,
      provider,
      settings: context.settings,
      conversationId,
      userText: 'History?',
      now: clock,
    });
    expect(result.text).toBe('Recovered.');
    expect(result.trace.map((entry) => [entry.name, entry.ok, entry.summary])).toEqual([
      ['get_exercise_history', false, 'Malformed arguments'],
      ['get_exercise_history', false, 'Invalid arguments'],
      ['drop_database', false, 'Unknown tool'],
    ]);
    const toolMessages = provider.requests[1]!.messages.filter(
      (message) => message.role === 'tool',
    );
    expect(JSON.parse(toolMessages[1]!.content!)).toEqual({
      error: expect.stringContaining('exercise'),
    });
  });

  it('forbids tools on the last step and fails when the model keeps calling them', async () => {
    const { db, conversationId, context } = await coachFixture();
    const looping = Array.from({ length: MAX_AGENT_STEPS }, () => ({
      toolCalls: [call('get_current_program', {})],
    }));
    const provider = new ScriptedProvider(looping);
    await expect(
      runCoachTurn({
        db,
        provider,
        settings: context.settings,
        conversationId,
        userText: 'Loop',
        now: clock,
      }),
    ).rejects.toBeInstanceOf(AgentError);
    expect(provider.requests).toHaveLength(MAX_AGENT_STEPS);
    expect(provider.requests.at(-1)!.toolChoice).toBe('none');
    expect(provider.requests.slice(0, -1).every((request) => request.toolChoice === 'auto')).toBe(
      true,
    );
  });

  it('falls back to chat-only mode when the model cannot use tools', async () => {
    const { db, conversationId, context } = await coachFixture();
    const provider = new ScriptedProvider([
      new ProviderError('unsupported', 'no tools'),
      { text: 'General advice.' },
    ]);
    const result = await runCoachTurn({
      db,
      provider,
      settings: context.settings,
      conversationId,
      userText: 'Hi',
      now: clock,
    });
    expect(result.chatOnly).toBe(true);
    expect(result.text).toBe(`${CHAT_ONLY_NOTICE}\n\nGeneral advice.`);
    expect(provider.requests[1]!.tools).toBeUndefined();
    expect(provider.requests[1]!.messages[0]!.content).toContain('cannot read the user');
  });

  it('keeps the question after a failure and answers it on retry without duplicating it', async () => {
    const { db, conversationId, context } = await coachFixture();
    const slot = (await getActiveProgramDetail(db))!.days[0]!.exercises[0]!;
    const provider = new ScriptedProvider([
      {
        toolCalls: [
          call('propose_program_change', {
            programExerciseId: slot.id,
            sets: 4,
            reason: 'More practice',
          }),
        ],
      },
      new ProviderError('rate_limit', 'Rate limit reached.'),
      { text: 'Here is the answer.' },
    ]);
    await expect(
      runCoachTurn({
        db,
        provider,
        settings: context.settings,
        conversationId,
        userText: 'Question',
        now: clock,
      }),
    ).rejects.toMatchObject({ kind: 'rate_limit' });
    expect((await listMessages(db, conversationId)).map((message) => message.role)).toEqual([
      'user',
    ]);
    expect((await listProposals(db, conversationId))[0]).toMatchObject({
      status: 'failed',
      messageId: null,
    });

    const retry = await runCoachTurn({
      db,
      provider,
      settings: context.settings,
      conversationId,
      now: clock,
    });
    expect(retry.text).toBe('Here is the answer.');
    expect((await listMessages(db, conversationId)).map((message) => message.content)).toEqual([
      'Question',
      'Here is the answer.',
    ]);
  });

  it('rejects empty answers and empty questions', async () => {
    const { db, conversationId, context } = await coachFixture();
    const provider = new ScriptedProvider([{ text: '   ' }]);
    await expect(
      runCoachTurn({
        db,
        provider,
        settings: context.settings,
        conversationId,
        userText: 'Hello',
        now: clock,
      }),
    ).rejects.toThrow(/empty answer/);
    await expect(
      runCoachTurn({
        db,
        provider,
        settings: context.settings,
        conversationId,
        userText: '  ',
        now: clock,
      }),
    ).rejects.toThrow(/Type a question/);
  });

  it('sends only recent conversation history', async () => {
    const { db, conversationId, context } = await coachFixture();
    const provider = new ScriptedProvider(
      Array.from({ length: 10 }, (_, index) => ({ text: `Answer ${index}` })),
    );
    for (let index = 0; index < 10; index += 1) {
      await runCoachTurn({
        db,
        provider,
        settings: context.settings,
        conversationId,
        userText: `Question ${index}`,
        now: clock,
      });
    }
    const last = provider.requests.at(-1)!;
    const history = last.messages.slice(1);
    // The last 12 messages start with an answer, which is dropped so the history starts with a question.
    expect(history).toHaveLength(11);
    expect(history.at(-1)).toEqual({ role: 'user', content: 'Question 9' });
    expect(history[0]).toEqual({ role: 'user', content: 'Question 4' });
  });
});
