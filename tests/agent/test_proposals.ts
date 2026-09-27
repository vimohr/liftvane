import { describe, expect, it } from 'vitest';
import { acceptProposal, rejectProposal } from '@/agent/proposals';
import { proposeExerciseSwapTool, proposeProgramChangeTool } from '@/agent/tools/mutationTools';
import { ConflictError } from '@/db/errors';
import { getProposal } from '@/db/repositories/coach';
import {
  getActiveProgramDetail,
  getProgramExercise,
  updateProgramExercise,
} from '@/db/repositories/programs';
import { getWorkoutDetail, startProgramWorkout } from '@/db/repositories/workouts';
import { T0 } from '../fixtures';
import { coachFixture } from './helpers';

async function proposeLoad(fixture: Awaited<ReturnType<typeof coachFixture>>, delta = 2.5) {
  const slot = (await getActiveProgramDetail(fixture.db))!.days[0]!.exercises[0]!;
  const result = await proposeProgramChangeTool.execute(
    proposeProgramChangeTool.schema.parse({
      programExerciseId: slot.id,
      targetLoad: slot.targetWeight! + delta,
      reason: 'Rule satisfied',
    }),
    fixture.context,
  );
  return { slot, proposalId: (result.data as { proposalId: string }).proposalId };
}

describe('accepting and rejecting proposals', () => {
  it('applies an accepted load change', async () => {
    const fixture = await coachFixture();
    const { slot, proposalId } = await proposeLoad(fixture);
    expect(await acceptProposal(fixture.db, proposalId)).toEqual({ status: 'accepted' });
    expect((await getProgramExercise(fixture.db, slot.id)).targetWeight).toBe(
      slot.targetWeight! + 2.5,
    );
    expect((await getProposal(fixture.db, proposalId)).status).toBe('accepted');
    await expect(acceptProposal(fixture.db, proposalId)).rejects.toBeInstanceOf(ConflictError);
  });

  it('changes nothing when rejected', async () => {
    const fixture = await coachFixture();
    const { slot, proposalId } = await proposeLoad(fixture);
    await rejectProposal(fixture.db, proposalId);
    expect((await getProgramExercise(fixture.db, slot.id)).targetWeight).toBe(slot.targetWeight);
    expect((await getProposal(fixture.db, proposalId)).status).toBe('rejected');
  });

  it('refuses stale proposals when the program changed meanwhile', async () => {
    const fixture = await coachFixture();
    const { slot, proposalId } = await proposeLoad(fixture);
    await updateProgramExercise(fixture.db, slot.id, { targetWeight: slot.targetWeight! + 5 });
    const outcome = await acceptProposal(fixture.db, proposalId);
    expect(outcome.status).toBe('failed');
    expect((await getProgramExercise(fixture.db, slot.id)).targetWeight).toBe(
      slot.targetWeight! + 5,
    );
    expect((await getProposal(fixture.db, proposalId)).status).toBe('failed');
  });

  it('updates the target of a workout in progress', async () => {
    const fixture = await coachFixture();
    const program = (await getActiveProgramDetail(fixture.db))!;
    const workoutId = await startProgramWorkout(fixture.db, program.days[0]!.id, { now: T0 });
    const { slot, proposalId } = await proposeLoad(fixture);
    await acceptProposal(fixture.db, proposalId);
    const workout = await getWorkoutDetail(fixture.db, workoutId);
    expect(
      workout.exercises.find((exercise) => exercise.programExerciseId === slot.id)?.target?.weight,
    ).toBe(slot.targetWeight! + 2.5);
  });

  it('swaps the exercise and resets the target load', async () => {
    const fixture = await coachFixture();
    const slot = (await getActiveProgramDetail(fixture.db))!.days[0]!.exercises[1]!;
    const result = await proposeExerciseSwapTool.execute(
      {
        programExerciseId: slot.id,
        newExercise: 'chest supported row',
        reason: 'Lower back fatigue',
      },
      fixture.context,
    );
    await acceptProposal(fixture.db, (result.data as { proposalId: string }).proposalId);
    const updated = await getProgramExercise(fixture.db, slot.id);
    expect(updated.exerciseId).toBe('chest-supported-row');
    expect(updated.targetWeight).toBeNull();
    expect(updated.targetSets).toBe(slot.targetSets);
  });
});
