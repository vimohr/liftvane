import { describe, expect, it } from 'vitest';
import { ValidationError } from '@/db/errors';
import {
  archiveExercise,
  createCustomExercise,
  findExerciseByExactName,
  getExercise,
  listExercises,
  searchExercises,
  seedExercises,
  updateCustomExercise,
} from '@/db/repositories/exercises';
import { SEED_EXERCISES } from '@/db/seed/exercises';
import { createTestDatabase } from '../../fixtures';

const custom = {
  name: 'Zercher Squat',
  category: 'legs',
  mechanic: 'compound',
  equipment: 'barbell',
  primaryMuscles: ['quads', 'glutes'],
  secondaryMuscles: ['glutes', 'upper_back'],
} as const;

describe('exercise library', () => {
  it('seeds the built-in library once', async () => {
    const db = await createTestDatabase();
    expect(await listExercises(db)).toHaveLength(SEED_EXERCISES.length);
    expect(await seedExercises(db)).toBe(0);
    const bench = await getExercise(db, 'bench-press');
    expect(bench).toMatchObject({
      name: 'Bench Press',
      equipment: 'barbell',
      primaryMuscles: ['chest'],
      isCustom: false,
    });
  });

  it('has unique ids and names in the seed', () => {
    expect(new Set(SEED_EXERCISES.map((exercise) => exercise.id)).size).toBe(SEED_EXERCISES.length);
    expect(new Set(SEED_EXERCISES.map((exercise) => exercise.name.toLowerCase())).size).toBe(
      SEED_EXERCISES.length,
    );
  });

  it('creates custom exercises and removes duplicate secondary muscles', async () => {
    const db = await createTestDatabase();
    const created = await createCustomExercise(db, {
      ...custom,
      primaryMuscles: [...custom.primaryMuscles],
      secondaryMuscles: [...custom.secondaryMuscles],
    });
    expect(created.isCustom).toBe(true);
    expect(created.secondaryMuscles).toEqual(['upper_back']);
    expect((await findExerciseByExactName(db, 'zercher squat'))?.id).toBe(created.id);
  });

  it('rejects duplicate names case-insensitively', async () => {
    const db = await createTestDatabase();
    await expect(
      createCustomExercise(db, {
        ...custom,
        name: 'bench press',
        primaryMuscles: ['chest'],
        secondaryMuscles: [],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('only edits and archives custom exercises', async () => {
    const db = await createTestDatabase();
    const created = await createCustomExercise(db, {
      ...custom,
      primaryMuscles: ['quads'],
      secondaryMuscles: [],
    });
    const renamed = await updateCustomExercise(db, created.id, {
      ...custom,
      name: 'Zercher Box Squat',
      primaryMuscles: ['quads'],
      secondaryMuscles: [],
    });
    expect(renamed.name).toBe('Zercher Box Squat');
    await expect(
      updateCustomExercise(db, 'bench-press', {
        ...custom,
        primaryMuscles: ['quads'],
        secondaryMuscles: [],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await archiveExercise(db, created.id);
    expect((await listExercises(db)).some((exercise) => exercise.id === created.id)).toBe(false);
    expect(
      (await listExercises(db, { includeArchived: true })).some(
        (exercise) => exercise.id === created.id,
      ),
    ).toBe(true);
  });
});

describe('searchExercises', () => {
  it('ranks exact, prefix and token matches', async () => {
    const db = await createTestDatabase();
    const all = await listExercises(db);
    expect(searchExercises(all, 'bench press')[0]?.id).toBe('bench-press');
    expect(
      searchExercises(all, 'bench')
        .slice(0, 2)
        .map((exercise) => exercise.id),
    ).toContain('bench-press');
    expect(searchExercises(all, 'bench', 10, new Map([['bench-press', 5]]))[0]?.id).toBe(
      'bench-press',
    );
    expect(searchExercises(all, 'squat back')[0]?.id).toBe('back-squat');
    expect(searchExercises(all, 'rdl')).toEqual([]);
    expect(searchExercises(all, 'romanian')[0]?.id).toBe('romanian-deadlift');
  });
});
