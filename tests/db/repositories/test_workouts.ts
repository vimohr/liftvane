import { describe, expect, it } from 'vitest';
import { ConflictError, ValidationError } from '@/db/errors';
import { createProgramFromTemplate, getActiveProgramDetail } from '@/db/repositories/programs';
import {
  addSet,
  addWorkoutExercise,
  completeSet,
  deleteSet,
  finishWorkout,
  getActiveWorkoutId,
  getWorkoutDetail,
  listWorkoutSummaries,
  moveWorkoutExercise,
  removeWorkoutExercise,
  replaceWorkoutExercise,
  startEmptyWorkout,
  startProgramWorkout,
  uncompleteSet,
  updateSet,
} from '@/db/repositories/workouts';
import { PROGRAM_TEMPLATES } from '@/db/seed/templates';
import { createTestDatabase, T0 } from '../../fixtures';

async function withProgram() {
  const db = await createTestDatabase();
  await createProgramFromTemplate(db, PROGRAM_TEMPLATES[0]!, { now: T0 });
  const program = (await getActiveProgramDetail(db))!;
  return { db, program, upperA: program.days[0]! };
}

describe('starting workouts', () => {
  it('copies the program prescription and creates pending sets', async () => {
    const { db, upperA } = await withProgram();
    const workoutId = await startProgramWorkout(db, upperA.id, {
      now: T0,
      targetWeights: new Map([[upperA.exercises[0]!.id, 80]]),
    });
    const workout = await getWorkoutDetail(db, workoutId);
    expect(workout).toMatchObject({
      name: 'Upper A',
      programDayName: 'Upper A',
      programName: 'Upper / Lower',
      completedAt: null,
    });
    expect(workout.exercises).toHaveLength(upperA.exercises.length);
    const bench = workout.exercises[0]!;
    expect(bench.exercise.name).toBe('Bench Press');
    expect(bench.target).toEqual({ sets: 3, minReps: 6, maxReps: 8, rir: 2, weight: 80 });
    expect(bench.sets.map((set) => [set.setNumber, set.completedAt])).toEqual([
      [1, null],
      [2, null],
      [3, null],
    ]);
    expect(await getActiveWorkoutId(db)).toBe(workoutId);
  });

  it('refuses a second workout in progress', async () => {
    const { db, upperA } = await withProgram();
    await startProgramWorkout(db, upperA.id, { now: T0 });
    await expect(startEmptyWorkout(db, 'Extra', T0)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('logging sets', () => {
  it('completes, edits, uncompletes and deletes sets with renumbering', async () => {
    const db = await createTestDatabase();
    const workoutId = await startEmptyWorkout(db, 'Push', T0);
    const workoutExerciseId = await addWorkoutExercise(db, workoutId, 'bench-press', {
      initialSets: 3,
    });
    let detail = await getWorkoutDetail(db, workoutId);
    const [first, second, third] = detail.exercises[0]!.sets;

    const done = await completeSet(db, first!.id, { weight: 80, reps: 8, rir: 2 }, T0 + 1000);
    expect(done).toMatchObject({ weight: 80, reps: 8, rir: 2, completedAt: T0 + 1000 });
    await updateSet(db, second!.id, { isWarmup: true, weight: 40 });
    await uncompleteSet(db, first!.id);
    await deleteSet(db, second!.id);
    const extra = await addSet(db, workoutExerciseId);

    detail = await getWorkoutDetail(db, workoutId);
    const sets = detail.exercises[0]!.sets;
    expect(sets.map((set) => [set.id, set.setNumber])).toEqual([
      [first!.id, 1],
      [third!.id, 2],
      [extra, 3],
    ]);
    expect(sets[0]!.completedAt).toBeNull();
  });

  it('validates set values', async () => {
    const db = await createTestDatabase();
    const workoutId = await startEmptyWorkout(db, 'Push', T0);
    await addWorkoutExercise(db, workoutId, 'bench-press');
    const setId = (await getWorkoutDetail(db, workoutId)).exercises[0]!.sets[0]!.id;
    await expect(completeSet(db, setId, { weight: -1, reps: 5, rir: null })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      completeSet(db, setId, { weight: 50, reps: 2.5, rir: null }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(updateSet(db, setId, { rir: 11 })).rejects.toBeInstanceOf(ValidationError);
  });

  it('reorders, replaces and removes exercises', async () => {
    const db = await createTestDatabase();
    const workoutId = await startEmptyWorkout(db, 'Mixed', T0);
    const a = await addWorkoutExercise(db, workoutId, 'bench-press');
    const b = await addWorkoutExercise(db, workoutId, 'barbell-row');
    await moveWorkoutExercise(db, b, 0);
    await replaceWorkoutExercise(db, a, 'dumbbell-bench-press');
    let detail = await getWorkoutDetail(db, workoutId);
    expect(detail.exercises.map((exercise) => exercise.exerciseId)).toEqual([
      'barbell-row',
      'dumbbell-bench-press',
    ]);
    await removeWorkoutExercise(db, b);
    detail = await getWorkoutDetail(db, workoutId);
    expect(detail.exercises.map((exercise) => [exercise.exerciseId, exercise.sortOrder])).toEqual([
      ['dumbbell-bench-press', 0],
    ]);
  });
});

describe('finishing workouts', () => {
  it('drops pending sets and empty exercises', async () => {
    const { db, upperA } = await withProgram();
    const workoutId = await startProgramWorkout(db, upperA.id, { now: T0 });
    const detail = await getWorkoutDetail(db, workoutId);
    const benchSets = detail.exercises[0]!.sets;
    await completeSet(db, benchSets[0]!.id, { weight: 80, reps: 8, rir: 2 }, T0 + 60_000);
    await updateSet(db, benchSets[1]!.id, { weight: 80, reps: 7 });
    await finishWorkout(db, workoutId, { now: T0 + 3_600_000 });

    const finished = await getWorkoutDetail(db, workoutId);
    expect(finished.completedAt).toBe(T0 + 3_600_000);
    expect(finished.exercises).toHaveLength(1);
    expect(finished.exercises[0]!.sets).toHaveLength(1);
    expect(await getActiveWorkoutId(db)).toBeNull();
  });

  it('can complete filled pending sets', async () => {
    const { db, upperA } = await withProgram();
    const workoutId = await startProgramWorkout(db, upperA.id, { now: T0 });
    const sets = (await getWorkoutDetail(db, workoutId)).exercises[0]!.sets;
    await completeSet(db, sets[0]!.id, { weight: 80, reps: 8, rir: 2 }, T0 + 60_000);
    await updateSet(db, sets[1]!.id, { weight: 80, reps: 7 });
    await finishWorkout(db, workoutId, { now: T0 + 3_600_000, completeFilledSets: true });
    expect((await getWorkoutDetail(db, workoutId)).exercises[0]!.sets).toHaveLength(2);
  });

  it('refuses to finish a workout without completed sets and leaves it intact', async () => {
    const { db, upperA } = await withProgram();
    const workoutId = await startProgramWorkout(db, upperA.id, { now: T0 });
    await expect(finishWorkout(db, workoutId, { now: T0 + 1000 })).rejects.toBeInstanceOf(
      ValidationError,
    );
    const detail = await getWorkoutDetail(db, workoutId);
    expect(detail.completedAt).toBeNull();
    expect(detail.exercises).toHaveLength(upperA.exercises.length);
  });

  it('summarizes completed workouts', async () => {
    const { db, upperA } = await withProgram();
    const workoutId = await startProgramWorkout(db, upperA.id, { now: T0 });
    const detail = await getWorkoutDetail(db, workoutId);
    await completeSet(
      db,
      detail.exercises[0]!.sets[0]!.id,
      { weight: 80, reps: 8, rir: 2 },
      T0 + 1,
    );
    await completeSet(
      db,
      detail.exercises[0]!.sets[1]!.id,
      { weight: 80, reps: 8, rir: 2 },
      T0 + 2,
    );
    await completeSet(
      db,
      detail.exercises[1]!.sets[0]!.id,
      { weight: 60, reps: 10, rir: 2 },
      T0 + 3,
    );
    await finishWorkout(db, workoutId, { now: T0 + 3_600_000 });
    const [summary] = await listWorkoutSummaries(db);
    expect(summary).toMatchObject({
      id: workoutId,
      exerciseCount: 2,
      completedSets: 3,
      tonnage: 1880,
      exerciseNames: ['Bench Press', 'Barbell Row'],
    });
  });
});
