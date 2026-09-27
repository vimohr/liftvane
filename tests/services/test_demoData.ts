import { describe, expect, it } from 'vitest';
import { ConflictError } from '@/db/errors';
import { listBodyMetrics } from '@/db/repositories/bodyMetrics';
import { getActiveProgramDetail } from '@/db/repositories/programs';
import { countCompletedWorkouts } from '@/db/repositories/workouts';
import { loadDemoData } from '@/services/demoData';
import { createTestDatabase, T0 } from '../fixtures';

describe('loadDemoData', () => {
  it('creates eight weeks of workouts with progressing targets', async () => {
    const db = await createTestDatabase();
    await loadDemoData(db, T0);
    const workouts = await countCompletedWorkouts(db);
    expect(workouts).toBeGreaterThanOrEqual(24);
    expect(workouts).toBeLessThanOrEqual(34);
    const bench = (await getActiveProgramDetail(db))!.days[0]!.exercises[0]!;
    expect(bench.exercise.name).toBe('Bench Press');
    expect(bench.targetWeight).toBeGreaterThan(70);
    expect((await listBodyMetrics(db, 'bodyweight')).length).toBe(8);
  });

  it('refuses to mix sample data with real history', async () => {
    const db = await createTestDatabase();
    await loadDemoData(db, T0);
    await expect(loadDemoData(db, T0)).rejects.toBeInstanceOf(ConflictError);
  });
});
