import { describe, expect, it } from 'vitest';
import {
  addCoachNoteTool,
  proposeExerciseSwapTool,
  proposeProgramChangeTool,
} from '@/agent/tools/mutationTools';
import { ToolError } from '@/agent/tools/types';
import { getProposal, listProposals } from '@/db/repositories/coach';
import {
  createProgram,
  getActiveProgramDetail,
  getProgramExercise,
  addProgramDay,
  addProgramExercise,
  DEFAULT_PROGRAM_EXERCISE,
} from '@/db/repositories/programs';
import { coachFixture } from '../helpers';

async function benchSlot(fixture: Awaited<ReturnType<typeof coachFixture>>) {
  const program = (await getActiveProgramDetail(fixture.db))!;
  return program.days[0]!.exercises[0]!;
}

describe('propose_program_change', () => {
  it('creates a pending proposal without touching the program', async () => {
    const fixture = await coachFixture();
    const slot = await benchSlot(fixture);
    const target = slot.targetWeight! + 2.5;
    const result = await proposeProgramChangeTool.execute(
      proposeProgramChangeTool.schema.parse({
        programExerciseId: slot.id,
        targetLoad: target,
        reason: 'Top of range twice',
      }),
      fixture.context,
    );
    const data = result.data as { proposalId: string; status: string; summary: string };
    expect(data.status).toBe('awaiting_user_approval');
    expect(data.summary).toContain(`load ${slot.targetWeight} → ${target} kg`);
    expect(fixture.context.proposalIds).toEqual([data.proposalId]);
    const proposal = await getProposal(fixture.db, data.proposalId);
    expect(proposal).toMatchObject({
      status: 'pending',
      kind: 'update_program_exercise',
      reason: 'Top of range twice',
    });
    expect((await getProgramExercise(fixture.db, slot.id)).targetWeight).toBe(slot.targetWeight);
  });

  it('enforces the deterministic safety gate', async () => {
    const fixture = await coachFixture();
    const slot = await benchSlot(fixture);
    const run = (args: Record<string, unknown>) =>
      proposeProgramChangeTool.execute(
        proposeProgramChangeTool.schema.parse({
          programExerciseId: slot.id,
          reason: 'test',
          ...args,
        }),
        fixture.context,
      );
    await expect(run({ targetLoad: slot.targetWeight! * 1.3 })).rejects.toThrow(/limited to 15 %/);
    await expect(run({ targetLoad: slot.targetWeight! })).rejects.toThrow(/No change/);
    await expect(run({ minReps: 10 })).rejects.toThrow(/Invalid rep range/);
    await expect(
      proposeProgramChangeTool.execute(
        proposeProgramChangeTool.schema.parse({
          programExerciseId: 'nope',
          reason: 'Testing',
          sets: 4,
        }),
        fixture.context,
      ),
    ).rejects.toBeInstanceOf(ToolError);
    expect(
      proposeProgramChangeTool.schema.safeParse({
        programExerciseId: slot.id,
        reason: 'Testing',
        sets: 40,
      }).success,
    ).toBe(false);
  });

  it('refuses to change inactive programs', async () => {
    const fixture = await coachFixture();
    const other = await createProgram(fixture.db, { name: 'Other' });
    const day = await addProgramDay(fixture.db, other, 'Day');
    const slotId = await addProgramExercise(fixture.db, day, {
      ...DEFAULT_PROGRAM_EXERCISE,
      exerciseId: 'bench-press',
    });
    await expect(
      proposeProgramChangeTool.execute(
        proposeProgramChangeTool.schema.parse({
          programExerciseId: slotId,
          sets: 4,
          reason: 'Testing',
        }),
        fixture.context,
      ),
    ).rejects.toThrow(/not part of the active program/);
  });

  it('supersedes an earlier pending proposal for the same exercise', async () => {
    const fixture = await coachFixture();
    const slot = await benchSlot(fixture);
    const first = await proposeProgramChangeTool.execute(
      proposeProgramChangeTool.schema.parse({
        programExerciseId: slot.id,
        sets: 4,
        reason: 'more volume',
      }),
      fixture.context,
    );
    await proposeProgramChangeTool.execute(
      proposeProgramChangeTool.schema.parse({
        programExerciseId: slot.id,
        sets: 5,
        reason: 'even more',
      }),
      fixture.context,
    );
    const statuses = (await listProposals(fixture.db, fixture.conversationId)).map(
      (proposal) => proposal.status,
    );
    expect(statuses).toEqual(['superseded', 'pending']);
    expect(
      (await getProposal(fixture.db, (first.data as { proposalId: string }).proposalId)).status,
    ).toBe('superseded');
  });
});

describe('propose_exercise_swap and add_coach_note', () => {
  it('proposes a swap to a resolved exercise', async () => {
    const fixture = await coachFixture();
    const slot = await benchSlot(fixture);
    const result = await proposeExerciseSwapTool.execute(
      { programExerciseId: slot.id, newExercise: 'dumbbell bench', reason: 'Shoulder-friendly' },
      fixture.context,
    );
    expect((result.data as { summary: string }).summary).toBe(
      'Upper A: Bench Press → Dumbbell Bench Press (target load resets)',
    );
    await expect(
      proposeExerciseSwapTool.execute(
        { programExerciseId: slot.id, newExercise: 'bench press', reason: 'Testing' },
        fixture.context,
      ),
    ).rejects.toThrow(/already in that slot/);
  });

  it('applies coach notes immediately', async () => {
    const fixture = await coachFixture();
    const slot = await benchSlot(fixture);
    await addCoachNoteTool.execute(
      { programExerciseId: slot.id, note: 'Pause the first rep on the chest.' },
      fixture.context,
    );
    expect((await getProgramExercise(fixture.db, slot.id)).coachNote).toBe(
      'Pause the first rep on the chest.',
    );
  });
});
