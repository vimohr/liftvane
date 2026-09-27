import { describe, expect, it } from 'vitest';
import { NotFoundError, ValidationError } from '@/db/errors';
import {
  addProgramDay,
  addProgramExercise,
  createProgram,
  createProgramFromTemplate,
  DEFAULT_PROGRAM_EXERCISE,
  deleteProgramDay,
  deleteProgramExercise,
  findActiveProgramSlots,
  getActiveProgramDetail,
  getNextProgramDay,
  getProgramDetail,
  listPrograms,
  moveProgramExercise,
  setActiveProgram,
  updateProgramExercise,
} from '@/db/repositories/programs';
import {
  finishWorkout,
  startProgramWorkout,
  completeSet,
  getWorkoutDetail,
} from '@/db/repositories/workouts';
import { PROGRAM_TEMPLATES } from '@/db/seed/templates';
import { createTestDatabase, T0 } from '../../fixtures';

const upperLower = PROGRAM_TEMPLATES.find((template) => template.id === 'upper-lower')!;

describe('program templates', () => {
  it('reference only existing exercises', async () => {
    const db = await createTestDatabase();
    for (const template of PROGRAM_TEMPLATES) {
      await createProgramFromTemplate(db, template, { activate: false, now: T0 });
    }
    const programs = await listPrograms(db);
    expect(programs).toHaveLength(PROGRAM_TEMPLATES.length);
  });

  it('creates an active program with ordered days and exercises', async () => {
    const db = await createTestDatabase();
    const id = await createProgramFromTemplate(db, upperLower, { now: T0 });
    const program = await getActiveProgramDetail(db);
    expect(program?.id).toBe(id);
    expect(program?.days.map((day) => day.name)).toEqual([
      'Upper A',
      'Lower A',
      'Upper B',
      'Lower B',
    ]);
    const bench = program!.days[0]!.exercises[0]!;
    expect(bench).toMatchObject({
      targetSets: 3,
      minReps: 6,
      maxReps: 8,
      targetRir: 2,
      sortOrder: 0,
    });
    expect(bench.exercise.name).toBe('Bench Press');
    expect(bench.progressionRule).toMatchObject({
      type: 'double_progression',
      requiredSuccesses: 2,
    });
  });
});

describe('program editing', () => {
  it('keeps exactly one active program', async () => {
    const db = await createTestDatabase();
    const first = await createProgram(db, { name: 'First', activate: true });
    const second = await createProgram(db, { name: 'Second', activate: true });
    const programs = await listPrograms(db);
    expect(programs.filter((program) => program.isActive).map((program) => program.id)).toEqual([
      second,
    ]);
    await setActiveProgram(db, first);
    expect((await getActiveProgramDetail(db))?.id).toBe(first);
    await expect(setActiveProgram(db, 'missing')).rejects.toBeInstanceOf(NotFoundError);
    expect((await getActiveProgramDetail(db))?.id).toBe(first);
  });

  it('adds, updates, reorders and deletes exercises', async () => {
    const db = await createTestDatabase();
    const programId = await createProgram(db, { name: 'P' });
    const dayId = await addProgramDay(db, programId, 'Day 1');
    const a = await addProgramExercise(db, dayId, {
      ...DEFAULT_PROGRAM_EXERCISE,
      exerciseId: 'bench-press',
    });
    const b = await addProgramExercise(db, dayId, {
      ...DEFAULT_PROGRAM_EXERCISE,
      exerciseId: 'barbell-row',
    });
    await moveProgramExercise(db, b, 0);
    let detail = await getProgramDetail(db, programId);
    expect(detail.days[0]!.exercises.map((exercise) => exercise.exerciseId)).toEqual([
      'barbell-row',
      'bench-press',
    ]);

    const updated = await updateProgramExercise(db, a, {
      targetWeight: 82.5,
      minReps: 6,
      maxReps: 8,
    });
    expect(updated).toMatchObject({ targetWeight: 82.5, minReps: 6, maxReps: 8 });
    await expect(updateProgramExercise(db, a, { minReps: 10, maxReps: 8 })).rejects.toBeInstanceOf(
      ValidationError,
    );

    await deleteProgramExercise(db, b);
    detail = await getProgramDetail(db, programId);
    expect(
      detail.days[0]!.exercises.map((exercise) => [exercise.exerciseId, exercise.sortOrder]),
    ).toEqual([['bench-press', 0]]);

    await deleteProgramDay(db, dayId);
    expect((await getProgramDetail(db, programId)).days).toHaveLength(0);
  });

  it('finds active program slots for an exercise', async () => {
    const db = await createTestDatabase();
    await createProgramFromTemplate(
      db,
      PROGRAM_TEMPLATES.find((template) => template.id === 'beginner-5x5')!,
      { now: T0 },
    );
    const squats = await findActiveProgramSlots(db, 'back-squat');
    expect(squats).toHaveLength(2);
  });
});

describe('getNextProgramDay', () => {
  it('rotates through days after completed workouts', async () => {
    const db = await createTestDatabase();
    await createProgramFromTemplate(db, upperLower, { now: T0 });
    const program = (await getActiveProgramDetail(db))!;
    expect((await getNextProgramDay(db, program))?.name).toBe('Upper A');

    const workoutId = await startProgramWorkout(db, program.days[0]!.id, { now: T0 });
    const detail = await getWorkoutDetail(db, workoutId);
    await completeSet(
      db,
      detail.exercises[0]!.sets[0]!.id,
      { weight: 80, reps: 8, rir: 2 },
      T0 + 60_000,
    );
    await finishWorkout(db, workoutId, { now: T0 + 3_600_000 });
    expect((await getNextProgramDay(db, program))?.name).toBe('Lower A');
  });
});
