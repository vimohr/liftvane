import { describe, expect, it } from 'vitest';
import { ConflictError } from '@/db/errors';
import {
  addMessage,
  attachProposalsToMessage,
  createConversation,
  createProposal,
  deleteConversation,
  getProposal,
  listConversations,
  listMessages,
  listProposals,
  resolveProposal,
} from '@/db/repositories/coach';
import { createTestDatabase, T0 } from '../../fixtures';

describe('coach repository', () => {
  it('stores conversations, messages with traces and proposals', async () => {
    const db = await createTestDatabase({ seed: false });
    const conversationId = await createConversation(db, 'Bench question', T0);
    await addMessage(
      db,
      { conversationId, role: 'user', content: 'Should I increase bench?' },
      T0 + 1,
    );
    const proposalId = await createProposal(
      db,
      {
        conversationId,
        kind: 'update_program_exercise',
        payload: { programExerciseId: 'x', changes: { targetWeight: 82.5 } },
        summary: 'Bench Press: 80 kg → 82.5 kg',
        reason: 'Rule satisfied',
      },
      T0 + 2,
    );
    const messageId = await addMessage(
      db,
      {
        conversationId,
        role: 'assistant',
        content: 'Yes.',
        model: 'test/model',
        trace: [
          {
            name: 'get_exercise_report',
            arguments: { exercise: 'bench' },
            ok: true,
            summary: '4 sessions',
            durationMs: 3,
          },
        ],
      },
      T0 + 3,
    );
    await attachProposalsToMessage(db, [proposalId], messageId);

    const messages = await listMessages(db, conversationId);
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(messages[1]!.trace?.[0]?.name).toBe('get_exercise_report');
    expect((await listConversations(db))[0]!.updatedAt).toBe(T0 + 3);

    const proposal = await getProposal(db, proposalId);
    expect(proposal).toMatchObject({
      messageId,
      status: 'pending',
      payload: { changes: { targetWeight: 82.5 } },
    });
    await resolveProposal(db, proposalId, 'accepted', { now: T0 + 4 });
    await expect(resolveProposal(db, proposalId, 'rejected')).rejects.toBeInstanceOf(ConflictError);
    expect((await listProposals(db, conversationId))[0]!.status).toBe('accepted');

    await deleteConversation(db, conversationId);
    expect(await listMessages(db, conversationId)).toEqual([]);
  });
});
