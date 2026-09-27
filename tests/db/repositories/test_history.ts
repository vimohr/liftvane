import { describe, expect, it } from 'vitest';
import {
  getExerciseSessions,
  getExerciseUsage,
  getMuscleSessions,
  getProgramSlotSessions,
} from '@/db/repositories/history';
import { createProgramFromTemplate, getActiveProgramDetail } from '@/db/repositories/programs';
import {
  completeSet,
  finishWorkout,
  getWorkoutDetail,
  startProgramWorkout,
  updateSet,
} from '@/db/repositories/workouts';
import type { Database } from '@/db/database';
import { PROGRAM_TEMPLATES } from '@/db/seed/templates';
import { createTestDatabase, T0 } from '../../fixtures';

const DAY = 86_400_000;

/** Logs an Upper A session where every bench set uses `weight` x `reps`. */
async function logUpperA(db: Database, dayId: string, start: number, weight: number, reps: number) {
  const workoutId = await startProgramWorkout(db, dayId, { now: start });
  const detail = await getWorkoutDetail(db, workoutId);
  const bench = detail.exercises[0]!;
  await updateSet(db, bench.sets[0]!.id, { isWarmup: true });
  for (const [index, set] of bench.sets.entries()) {
    await completeSet(
      db,
      set.id,
      { weight: index === 0 ? weight / 2 : weight, reps, rir: 2 },
      start + 60_000 * (index + 1),
    );
  }
  await finishWorkout(db, workoutId, { now: start + 3_600_000 });
  return workoutId;
}

describe('history queries', () => {
  it('returns completed sessions most recent first with sets in order', async () => {
    const db = await createTestDatabase();
    await createProgramFromTemplate(db, PROGRAM_TEMPLATES[0]!, { now: T0 });
    const program = (await getActiveProgramDetail(db))!;
    const upperA = program.days[0]!;
    const first = await logUpperA(db, upperA.id, T0, 80, 8);
    const second = await logUpperA(db, upperA.id, T0 + 3 * DAY, 82.5, 7);

    const sessions = await getExerciseSessions(db, 'bench-press');
    expect(sessions.map((session) => session.workoutId)).toEqual([second, first]);
    expect(sessions[0]!.sets).toEqual([
      { weight: 41.25, reps: 7, rir: 2, isWarmup: true },
      { weight: 82.5, reps: 7, rir: 2, isWarmup: false },
      { weight: 82.5, reps: 7, rir: 2, isWarmup: false },
    ]);
    expect(await getExerciseSessions(db, 'bench-press', { limit: 1 })).toHaveLength(1);
    expect(await getExerciseSessions(db, 'bench-press', { before: T0 + DAY })).toHaveLength(1);
    expect(await getExerciseSessions(db, 'bench-press', { excludeWorkoutId: second })).toHaveLength(
      1,
    );

    const slotSessions = await getProgramSlotSessions(db, upperA.exercises[0]!.id);
    expect(slotSessions).toHaveLength(2);

    const usage = await getExerciseUsage(db);
    expect(usage.get('bench-press')).toMatchObject({ sessions: 2, lastPerformed: T0 + 3 * DAY });
  });

  it('ignores the workout in progress', async () => {
    const db = await createTestDatabase();
    await createProgramFromTemplate(db, PROGRAM_TEMPLATES[0]!, { now: T0 });
    const upperA = (await getActiveProgramDetail(db))!.days[0]!;
    const workoutId = await startProgramWorkout(db, upperA.id, { now: T0 });
    const set = (await getWorkoutDetail(db, workoutId)).exercises[0]!.sets[0]!;
    await completeSet(db, set.id, { weight: 80, reps: 8, rir: 2 }, T0 + 1);
    expect(await getExerciseSessions(db, 'bench-press')).toEqual([]);
  });

  it('groups sets with muscle tags per workout and exercise', async () => {
    const db = await createTestDatabase();
    await createProgramFromTemplate(db, PROGRAM_TEMPLATES[0]!, { now: T0 });
    const upperA = (await getActiveProgramDetail(db))!.days[0]!;
    await logUpperA(db, upperA.id, T0, 80, 8);
    const sessions = await getMuscleSessions(db, { since: T0 - DAY });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ exerciseId: 'bench-press', primaryMuscles: ['chest'] });
  });
});
