import type { Database } from '@/db/database';
import { addBodyweight } from '@/db/repositories/bodyMetrics';
import {
  createProgramFromTemplate,
  getActiveProgramDetail,
  getProgramExercise,
} from '@/db/repositories/programs';
import { getSettings } from '@/db/repositories/settings';
import {
  completeSet,
  countCompletedWorkouts,
  finishWorkout,
  getWorkoutDetail,
  startProgramWorkout,
  updateSet,
} from '@/db/repositories/workouts';
import { ConflictError } from '@/db/errors';
import { PROGRAM_TEMPLATES } from '@/db/seed/templates';
import { addDays, DAY_MS, roundToStep, startOfDay } from '@/training';
import { applyProgressionUpdates, getProgressionUpdates } from './workoutReview';

/** Plausible starting loads (kg) for the Upper / Lower template. */
const STARTING_LOADS: Record<string, number> = {
  'bench-press': 70,
  'barbell-row': 60,
  'overhead-press': 40,
  'lat-pulldown': 55,
  'dumbbell-curl': 12,
  'triceps-pushdown': 25,
  'back-squat': 90,
  'romanian-deadlift': 80,
  'leg-press': 140,
  'lying-leg-curl': 40,
  'standing-calf-raise': 60,
  'incline-dumbbell-press': 24,
  'pull-up': 0,
  'seated-cable-row': 55,
  'lateral-raise': 8,
  'overhead-cable-triceps-extension': 20,
  'hammer-curl': 14,
  deadlift: 120,
  'bulgarian-split-squat': 16,
  'hip-thrust': 80,
  'leg-extension': 45,
  'seated-calf-raise': 40,
  'hanging-leg-raise': 0,
};

/** Small deterministic PRNG so the sample data is identical on every device. */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fills an empty database with eight weeks of Upper / Lower training (four sessions per week,
 * occasional skipped days), applying the progression rules after each workout exactly as the app
 * does, plus weekly bodyweight entries. Intended for trying the app and the coach.
 */
export async function loadDemoData(db: Database, now = Date.now()): Promise<void> {
  if ((await countCompletedWorkouts(db)) > 0) {
    throw new ConflictError('Sample data can only be added when no workouts have been logged.');
  }
  const random = mulberry32(42);
  const settings = await getSettings(db);
  let program = await getActiveProgramDetail(db);
  if (!program) {
    await createProgramFromTemplate(
      db,
      PROGRAM_TEMPLATES.find((template) => template.id === 'upper-lower')!,
      { now: now - 60 * DAY_MS },
    );
    program = (await getActiveProgramDetail(db))!;
  }
  const reps = new Map<string, number>();
  const today = startOfDay(now);
  const weekdayOffsets = [0, 1, 3, 4];
  // Eight weeks ending with the current week; days from today on are skipped.
  const firstMonday = addDays(today, -((new Date(today).getDay() + 6) % 7) - 7 * 7);
  let dayIndex = 0;

  for (let week = 0; week < 8; week += 1) {
    for (const offset of weekdayOffsets) {
      const date = addDays(firstMonday, week * 7 + offset);
      if (date >= today) continue;
      if (random() < 0.1) continue;
      const day = program.days[dayIndex % program.days.length]!;
      dayIndex += 1;
      const start =
        date + (17 + Math.floor(random() * 3)) * 3_600_000 + Math.floor(random() * 50) * 60_000;
      const workoutId = await startProgramWorkout(db, day.id, { now: start });
      const workout = await getWorkoutDetail(db, workoutId);
      let clock = start + 5 * 60_000;
      for (const exercise of workout.exercises) {
        const slotId = exercise.programExerciseId!;
        const slot = await getProgramExercise(db, slotId);
        const load = slot.targetWeight ?? STARTING_LOADS[exercise.exerciseId] ?? 20;
        const lastLoad = reps.get(`${slotId}:load`);
        const baseReps =
          lastLoad === load
            ? Math.min(slot.maxReps, (reps.get(slotId) ?? slot.minReps) + (random() < 0.7 ? 1 : 0))
            : slot.minReps;
        reps.set(slotId, baseReps);
        reps.set(`${slotId}:load`, load);
        for (const [index, set] of exercise.sets.entries()) {
          const fatigue = index === exercise.sets.length - 1 && random() < 0.35 ? 1 : 0;
          const setReps = Math.max(slot.minReps - 1, baseReps - fatigue);
          const rir = Math.max(
            0,
            (slot.targetRir ?? 2) - (fatigue ? 1 : 0) + (random() < 0.15 ? 1 : 0),
          );
          clock += 2.5 * 60_000;
          await completeSet(
            db,
            set.id,
            { weight: roundToStep(load, 0.5), reps: setReps, rir },
            clock,
          );
          if (index === 0 && exercise.exerciseId === 'bench-press' && week === 0) {
            await updateSet(db, set.id, { notes: 'Felt strong' });
          }
        }
      }
      await finishWorkout(db, workoutId, { now: clock + 5 * 60_000 });
      await applyProgressionUpdates(db, await getProgressionUpdates(db, workoutId, settings));
    }
    await addBodyweight(
      db,
      81.2 - week * 0.18 + (random() - 0.5) * 0.6,
      addDays(firstMonday, week * 7) + 7 * 3_600_000,
    );
  }
}
