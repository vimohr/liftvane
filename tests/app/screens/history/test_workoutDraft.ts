import { describe, expect, it } from 'vitest';
import {
  draftFromWorkout,
  newExerciseDraft,
  newSetDraft,
  parseWorkoutDraft,
} from '@/app/screens/history/workoutDraft';
import {
  addWorkoutExercise,
  completeSet,
  finishWorkout,
  getWorkoutDetail,
  startEmptyWorkout,
} from '@/db/repositories/workouts';
import { DEFAULT_SETTINGS, type AppSettings } from '@/types/settings';
import { createTestDatabase, localTime, T0 } from '../../../fixtures';

const LB_RPE: AppSettings = { ...DEFAULT_SETTINGS, units: 'lb', effortScale: 'rpe' };
/** Seconds and milliseconds that the inputs cannot show. */
const START = T0 + 12_345;
const DURATION = 47 * 60_000 + 6_789;

async function setup(settings = DEFAULT_SETTINGS) {
  const db = await createTestDatabase();
  const id = await startEmptyWorkout(db, 'Push', START);
  for (const exercise of ['bench-press', 'pull-up']) {
    await addWorkoutExercise(db, id, exercise);
  }
  const { exercises } = await getWorkoutDetail(db, id);
  await completeSet(db, exercises[0]!.sets[0]!.id, { weight: 81.3, reps: 8, rir: 1.25 }, START);
  await completeSet(db, exercises[1]!.sets[0]!.id, { weight: 0, reps: 10, rir: null }, START);
  await finishWorkout(db, id, { now: START + DURATION });
  const workout = await getWorkoutDetail(db, id);
  const draft = draftFromWorkout(workout, settings);
  return { workout, draft, parse: () => parseWorkoutDraft(draft, workout, settings) };
}

describe('parseWorkoutDraft', () => {
  it.each([
    ['kg and RIR', DEFAULT_SETTINGS],
    ['lb and RPE', LB_RPE],
  ])('keeps the exact stored values of untouched fields in %s', async (_, settings) => {
    const { parse } = await setup(settings);
    expect(parse()).toMatchObject({
      name: 'Push',
      startedAt: START,
      completedAt: START + DURATION,
      exercises: [
        { exerciseId: 'bench-press', sets: [{ weight: 81.3, reps: 8, rir: 1.25 }] },
        { exerciseId: 'pull-up', sets: [{ weight: 0, reps: 10, rir: null }] },
      ],
    });
  });

  it('converts typed values from the display unit and effort scale', async () => {
    const { draft, parse } = await setup(LB_RPE);
    Object.assign(draft.exercises[0]!.sets[0]!, { weight: '200', reps: '5', effort: '8,5' });
    const [set] = parse().exercises[0]!.sets;
    expect(set!.weight).toBeCloseTo(90.718, 3);
    expect(set).toMatchObject({ reps: 5, rir: 1.5 });
  });

  it('moves the end with the start and applies a new duration', async () => {
    const { draft, parse } = await setup();
    draft.start = '2026-09-22T18:30';
    const start = localTime('2026-09-22', 18) + 30 * 60_000;
    expect(parse()).toMatchObject({ startedAt: start, completedAt: start + DURATION });
    draft.minutes = '60';
    expect(parse().completedAt).toBe(start + 3_600_000);
  });

  it('adds sets like the one above and exercises with one empty set', async () => {
    const { workout, draft, parse } = await setup();
    const bench = draft.exercises[0]!;
    bench.sets.push(newSetDraft(bench.sets[0]));
    expect(parse().exercises[0]!.sets[1]).toMatchObject({ id: null, weight: 81.3, reps: 8 });
    draft.exercises.push(newExerciseDraft(workout.exercises[0]!.exercise));
    expect(parse).toThrow('Bench Press, set 1: enter the weight in kg.');
  });

  it('counts an empty weight as unloaded for bodyweight exercises only', async () => {
    const { draft, parse } = await setup();
    draft.exercises[1]!.sets[0]!.weight = '';
    expect(parse().exercises[1]!.sets[0]!.weight).toBe(0);
    draft.exercises[0]!.sets[0]!.weight = '';
    expect(parse).toThrow('enter the weight');
  });

  it.each([
    [{ weight: 'abc' }, 'Bench Press, set 1: enter the weight in kg.'],
    [{ reps: '2.5' }, 'Bench Press, set 1: enter a whole number of reps.'],
    [{ reps: '' }, 'Bench Press, set 1: enter a whole number of reps.'],
    [{ effort: '11' }, 'Bench Press, set 1: RIR must be between 0 and 10.'],
    [{ reps: '0', isWarmup: true }, 'Bench Press, warm-up set: enter a whole number of reps.'],
  ])('names the set to correct for %o', async (patch, message) => {
    const { draft, parse } = await setup();
    Object.assign(draft.exercises[0]!.sets[0]!, patch);
    expect(parse).toThrow(message);
  });

  it('requires a start and a duration', async () => {
    const { draft, parse } = await setup();
    draft.minutes = '';
    expect(parse).toThrow('Enter the duration in minutes.');
    draft.start = '';
    expect(parse).toThrow('Enter the date and time of the workout.');
  });
});
