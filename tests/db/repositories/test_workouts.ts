import { describe, expect, it } from 'vitest';
import { ConflictError, NotFoundError, ValidationError } from '@/db/errors';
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
  saveWorkoutEdit,
  startEmptyWorkout,
  startProgramWorkout,
  uncompleteSet,
  updateSet,
  type WorkoutEdit,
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

describe('editing finished workouts', () => {
  const HOUR = 3_600_000;

  /** Bench press with two sets and barbell row with one, from a program day. */
  async function finished() {
    const { db, upperA } = await withProgram();
    const id = await startProgramWorkout(db, upperA.id, { now: T0 });
    const { exercises } = await getWorkoutDetail(db, id);
    const values = { weight: 80, reps: 8, rir: 2 };
    await completeSet(db, exercises[0]!.sets[0]!.id, values, T0 + 1);
    await completeSet(db, exercises[0]!.sets[1]!.id, values, T0 + 2);
    await completeSet(db, exercises[1]!.sets[0]!.id, { ...values, weight: 60 }, T0 + 3);
    await finishWorkout(db, id, { now: T0 + HOUR });
    const workout = await getWorkoutDetail(db, id);
    const edit: WorkoutEdit = {
      name: workout.name,
      startedAt: workout.startedAt,
      completedAt: workout.completedAt!,
      exercises: workout.exercises.map((exercise) => ({
        id: exercise.id,
        exerciseId: exercise.exerciseId,
        sets: exercise.sets.map((set) => ({
          id: set.id,
          weight: set.weight!,
          reps: set.reps!,
          rir: set.rir,
          isWarmup: set.isWarmup,
        })),
      })),
    };
    return { db, id, workout, edit, save: () => saveWorkoutEdit(db, id, edit, T0 + 2 * HOUR) };
  }

  it('changes nothing when nothing was edited', async () => {
    const { db, id, workout, save } = await finished();
    await save();
    expect(await getWorkoutDetail(db, id)).toEqual(workout);
  });

  it('applies changes to the times, exercises and sets', async () => {
    const { db, id, workout, edit, save } = await finished();
    const [bench, row] = edit.exercises;
    edit.name = 'Upper, late';
    edit.startedAt = T0 - HOUR;
    edit.completedAt = T0 - HOUR / 2;
    bench!.sets.shift();
    bench!.sets[0]!.weight = 82.5;
    bench!.sets.push({ id: null, weight: 40, reps: 12, rir: null, isWarmup: true });
    const curl = {
      id: null,
      exerciseId: 'dumbbell-curl',
      sets: [{ id: null, weight: 12, reps: 10, rir: 1, isWarmup: false }],
    };
    edit.exercises = [curl, row!, bench!];
    await save();

    const after = await getWorkoutDetail(db, id);
    expect(after).toMatchObject({
      name: 'Upper, late',
      startedAt: T0 - HOUR,
      completedAt: T0 - HOUR / 2,
    });
    expect(after.exercises.map((exercise) => [exercise.exerciseId, exercise.sortOrder])).toEqual([
      ['dumbbell-curl', 0],
      ['barbell-row', 1],
      ['bench-press', 2],
    ]);
    const sets = after.exercises[2]!.sets;
    expect(sets.map((set) => [set.setNumber, set.weight, set.reps, set.isWarmup])).toEqual([
      [1, 82.5, 8, false],
      [2, 40, 12, true],
    ]);
    expect(sets[0]!.id).toBe(workout.exercises[0]!.sets[1]!.id);
    expect(
      after.exercises.flatMap((exercise) => exercise.sets).every((set) => set.completedAt !== null),
    ).toBe(true);
    expect(after.exercises[2]!.programExerciseId).toBe(workout.exercises[0]!.programExerciseId);
    expect((await listWorkoutSummaries(db))[0]).toMatchObject({
      completedSets: 4,
      tonnage: 82.5 * 8 + 60 * 8 + 12 * 10,
    });
  });

  it('removes and replaces exercises', async () => {
    const { db, id, edit, save } = await finished();
    edit.exercises.shift();
    edit.exercises[0]!.exerciseId = 'seated-cable-row';
    await save();
    const { exercises } = await getWorkoutDetail(db, id);
    expect(exercises).toHaveLength(1);
    expect(exercises[0]).toMatchObject({
      exerciseId: 'seated-cable-row',
      programExerciseId: null,
      sortOrder: 0,
    });
    expect(exercises[0]!.sets).toHaveLength(1);
  });

  it.each<[string, (edit: WorkoutEdit) => void]>([
    ['no exercises', (edit) => (edit.exercises = [])],
    ['an exercise without sets', (edit) => (edit.exercises[0]!.sets = [])],
    ['a set without reps', (edit) => (edit.exercises[1]!.sets[0]!.reps = 0)],
    ['an impossible weight', (edit) => (edit.exercises[1]!.sets[0]!.weight = 5000)],
    ['an empty name', (edit) => (edit.name = ' ')],
    ['an end in the future', (edit) => (edit.completedAt = T0 + 3 * HOUR)],
    ['an end before the start', (edit) => (edit.completedAt = T0 - 1)],
  ])('rejects %s and keeps the workout as it was', async (_, change) => {
    const { db, id, workout, edit, save } = await finished();
    edit.exercises[0]!.sets[0]!.weight = 100;
    change(edit);
    await expect(save()).rejects.toBeInstanceOf(ValidationError);
    expect(await getWorkoutDetail(db, id)).toEqual(workout);
  });

  it('refuses sets of another workout and workouts in progress', async () => {
    const { db, edit, save } = await finished();
    const active = await startEmptyWorkout(db, 'Now', T0 + HOUR);
    await addWorkoutExercise(db, active, 'bench-press');
    await expect(saveWorkoutEdit(db, active, edit, T0 + 2 * HOUR)).rejects.toBeInstanceOf(
      ConflictError,
    );
    edit.exercises[0]!.sets[0]!.id = (await getWorkoutDetail(db, active)).exercises[0]!.sets[0]!.id;
    await expect(save()).rejects.toBeInstanceOf(NotFoundError);
  });
});
