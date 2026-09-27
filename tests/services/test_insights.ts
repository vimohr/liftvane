import { describe, expect, it } from 'vitest';
import type { Database } from '@/db/database';
import { getSettings, updateSettings } from '@/db/repositories/settings';
import {
  addWorkoutExercise,
  completeSet,
  finishWorkout,
  getWorkoutDetail,
  startEmptyWorkout,
} from '@/db/repositories/workouts';
import {
  getExerciseInsights,
  getRecentPRs,
  getWeekComparison,
  getWeeklyMuscleVolume,
} from '@/services/insights';
import { createTestDatabase, T0 } from '../fixtures';

const DAY = 86_400_000;

async function logSession(
  db: Database,
  start: number,
  exerciseId: string,
  sets: [number, number][],
) {
  const workoutId = await startEmptyWorkout(db, 'Session', start);
  await addWorkoutExercise(db, workoutId, exerciseId, { initialSets: sets.length });
  const detail = await getWorkoutDetail(db, workoutId);
  for (const [index, [weight, reps]] of sets.entries()) {
    await completeSet(
      db,
      detail.exercises[0]!.sets[index]!.id,
      { weight, reps, rir: 2 },
      start + index + 1,
    );
  }
  await finishWorkout(db, workoutId, { now: start + 3_600_000 });
  return workoutId;
}

describe('insights', () => {
  it('summarizes an exercise', async () => {
    const db = await createTestDatabase();
    const settings = await getSettings(db);
    await logSession(db, T0 - 14 * DAY, 'back-squat', [
      [100, 5],
      [100, 5],
    ]);
    await logSession(db, T0 - 7 * DAY, 'back-squat', [
      [105, 5],
      [105, 5],
    ]);
    await logSession(db, T0 - 2 * DAY, 'back-squat', [
      [110, 5],
      [110, 4],
    ]);
    const insights = await getExerciseInsights(db, 'back-squat', settings, { now: T0 });
    expect(insights.sessions).toHaveLength(3);
    expect(insights.records.heaviestWeight?.value).toBe(110);
    expect(insights.trend.direction).toBe('improving');
    expect(insights.daysSinceLast).toBe(2);
    expect(insights.e1rmSeries.map((point) => point.e1rm)).toEqual([116.7, 122.5, 128.3]);
    expect(insights.weeklyVolume).toHaveLength(12);
    expect(insights.slots).toEqual([]);
  });

  it('converts to pounds for display', async () => {
    const db = await createTestDatabase();
    await updateSettings(db, { units: 'lb' });
    const settings = await getSettings(db);
    await logSession(db, T0 - DAY, 'bench-press', [[100, 5]]);
    const insights = await getExerciseInsights(db, 'bench-press', settings, { now: T0 });
    expect(insights.sessions[0]!.sets[0]!.weight).toBe(220.46);
  });

  it('lists recent PRs', async () => {
    const db = await createTestDatabase();
    const settings = await getSettings(db);
    await logSession(db, T0 - 30 * DAY, 'deadlift', [[140, 5]]);
    await logSession(db, T0 - 3 * DAY, 'deadlift', [
      [150, 5],
      [140, 5],
    ]);
    const prs = await getRecentPRs(db, settings, { days: 14, now: T0 });
    expect(prs).toEqual([
      expect.objectContaining({
        exerciseName: 'Deadlift',
        weight: 150,
        reps: 5,
        types: ['weight', 'e1rm'],
      }),
    ]);
  });

  it('compares this week with last week and counts muscle sets', async () => {
    const db = await createTestDatabase();
    const settings = await getSettings(db);
    // T0 is Wednesday 2026-09-23; the week starts on Monday 2026-09-21.
    await logSession(db, T0 - DAY, 'bench-press', [
      [80, 8],
      [80, 8],
    ]);
    await logSession(db, T0 - 7 * DAY, 'bench-press', [[80, 8]]);
    const comparison = await getWeekComparison(db, settings, T0);
    expect(comparison.thisWeek).toEqual({ workouts: 1, workingSets: 2, tonnage: 1280 });
    expect(comparison.lastWeek).toEqual({ workouts: 1, workingSets: 1, tonnage: 640 });
    const muscles = await getWeeklyMuscleVolume(db, settings, { weeks: 2, now: T0 });
    expect(muscles.map((week) => week.sets.chest)).toEqual([1, 2]);
    expect(muscles[1]!.sets.triceps).toBe(1);
  });
});
