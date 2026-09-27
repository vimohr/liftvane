import { describe, expect, it } from 'vitest';
import type { Database } from '@/db/database';
import {
  createProgramFromTemplate,
  getActiveProgramDetail,
  getProgramExercise,
} from '@/db/repositories/programs';
import { updateSettings } from '@/db/repositories/settings';
import {
  completeSet,
  finishWorkout,
  getWorkoutDetail,
  startProgramWorkout,
} from '@/db/repositories/workouts';
import { PROGRAM_TEMPLATES } from '@/db/seed/templates';
import { getSettings } from '@/db/repositories/settings';
import {
  applyProgressionUpdates,
  getProgressionUpdates,
  getWorkoutLiveContext,
  getWorkoutReview,
  prFlagsForExercise,
} from '@/services/workoutReview';
import { toKg } from '@/training/units';
import { createTestDatabase, T0 } from '../fixtures';

const DAY = 86_400_000;

async function setup() {
  const db = await createTestDatabase();
  await createProgramFromTemplate(
    db,
    PROGRAM_TEMPLATES.find((template) => template.id === 'upper-lower')!,
    { now: T0 },
  );
  const program = (await getActiveProgramDetail(db))!;
  const upperA = program.days[0]!;
  const benchSlot = upperA.exercises[0]!;
  return { db, upperA, benchSlot };
}

/** Logs Upper A with the given bench sets (kg) and finishes it. Other exercises are skipped. */
async function logBench(
  db: Database,
  dayId: string,
  start: number,
  sets: [number, number, number][],
) {
  const workoutId = await startProgramWorkout(db, dayId, { now: start });
  const detail = await getWorkoutDetail(db, workoutId);
  const bench = detail.exercises[0]!;
  for (const [index, [weight, reps, rir]] of sets.entries()) {
    await completeSet(
      db,
      bench.sets[index]!.id,
      { weight, reps, rir },
      start + 60_000 * (index + 1),
    );
  }
  await finishWorkout(db, workoutId, { now: start + 3_600_000 });
  return workoutId;
}

describe('progression after workouts (definition-of-done flow)', () => {
  it('establishes a baseline, then increases the load after two successful sessions', async () => {
    const { db, upperA, benchSlot } = await setup();
    const settings = await getSettings(db);

    const first = await logBench(db, upperA.id, T0, [
      [80, 8, 2],
      [80, 8, 2],
      [80, 8, 2],
    ]);
    const baseline = await getProgressionUpdates(db, first, settings);
    expect(baseline).toEqual([
      expect.objectContaining({
        programExerciseId: benchSlot.id,
        fromKg: null,
        toKg: 80,
        action: 'hold',
      }),
    ]);
    await applyProgressionUpdates(db, baseline);
    expect((await getProgramExercise(db, benchSlot.id)).targetWeight).toBe(80);

    const second = await logBench(db, upperA.id, T0 + 3 * DAY, [
      [80, 8, 2],
      [80, 8, 2],
      [80, 8, 3],
    ]);
    const increase = await getProgressionUpdates(db, second, settings);
    expect(increase).toEqual([
      expect.objectContaining({ fromKg: 80, toKg: 82.5, action: 'increase_load' }),
    ]);
    expect(increase[0]!.explanation).toContain('Increase to 82.5 kg');
    await applyProgressionUpdates(db, increase);

    const third = await logBench(db, upperA.id, T0 + 7 * DAY, [
      [82.5, 8, 2],
      [82.5, 7, 1],
      [82.5, 7, 1],
    ]);
    expect(await getProgressionUpdates(db, third, settings)).toEqual([]);
    expect((await getProgramExercise(db, benchSlot.id)).targetWeight).toBe(82.5);
  });

  it('works in pounds', async () => {
    const { db, upperA, benchSlot } = await setup();
    await updateSettings(db, { units: 'lb' });
    const settings = await getSettings(db);
    const lb = (value: number) => toKg(value, 'lb');
    await logBench(db, upperA.id, T0, [
      [lb(135), 8, 2],
      [lb(135), 8, 2],
      [lb(135), 8, 2],
    ]);
    const second = await logBench(db, upperA.id, T0 + 3 * DAY, [
      [lb(135), 8, 2],
      [lb(135), 8, 2],
      [lb(135), 8, 2],
    ]);
    const [update] = await getProgressionUpdates(db, second, settings);
    expect(update?.action).toBe('increase_load');
    expect(update?.toKg).toBeCloseTo(lb(140), 6);
    expect(update?.explanation).toContain('Increase to 140 lb (+5 lb)');
    await applyProgressionUpdates(db, [update!]);
    expect((await getProgramExercise(db, benchSlot.id)).targetWeight).toBeCloseTo(lb(140), 6);
  });
});

describe('workout review and live context', () => {
  it('reports totals and PRs against earlier sessions', async () => {
    const { db, upperA } = await setup();
    const settings = await getSettings(db);
    await logBench(db, upperA.id, T0, [
      [80, 8, 2],
      [80, 8, 2],
      [80, 7, 2],
    ]);
    const second = await logBench(db, upperA.id, T0 + 3 * DAY, [
      [82.5, 8, 2],
      [82.5, 6, 1],
      [82.5, 6, 1],
    ]);
    const review = await getWorkoutReview(db, second, settings);
    expect(review.durationMinutes).toBe(60);
    expect(review.workingSets).toBe(3);
    expect(review.tonnage).toBe(1650);
    expect(review.prCount).toBe(1);
    expect(review.exercises[0]).toMatchObject({
      name: 'Bench Press',
      bestSet: { weight: 82.5, reps: 8 },
      prs: [{ setNumber: 1, types: ['weight', 'e1rm'], weight: 82.5, reps: 8 }],
    });
  });

  it('provides previous sets and progression for a workout in progress', async () => {
    const { db, upperA } = await setup();
    const settings = await getSettings(db);
    await logBench(db, upperA.id, T0, [
      [80, 8, 2],
      [80, 8, 2],
      [80, 8, 2],
    ]);
    const workoutId = await startProgramWorkout(db, upperA.id, { now: T0 + 3 * DAY });
    const workout = await getWorkoutDetail(db, workoutId);
    const contexts = await getWorkoutLiveContext(db, workout, settings);
    const bench = contexts.get(workout.exercises[0]!.id)!;
    expect(bench.previous?.sets.map((set) => set.weight)).toEqual([80, 80, 80]);
    expect(bench.progression?.suggestion.action).toBe('hold');
    expect(bench.progression?.suggestion.consecutiveSuccesses).toBe(1);

    await completeSet(
      db,
      workout.exercises[0]!.sets[0]!.id,
      { weight: 85, reps: 5, rir: 2 },
      T0 + 3 * DAY + 1,
    );
    const updated = await getWorkoutDetail(db, workoutId);
    expect(prFlagsForExercise(updated, updated.exercises[0]!, bench.history, settings)).toEqual([
      ['weight'],
      [],
      [],
    ]);
  });
});
