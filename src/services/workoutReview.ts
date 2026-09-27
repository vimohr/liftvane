import type { SqlExecutor } from '@/db/driver';
import { getExerciseSessions, type ExerciseSession } from '@/db/repositories/history';
import { getProgramExerciseDetail, updateProgramExercise } from '@/db/repositories/programs';
import { getWorkoutDetail } from '@/db/repositories/workouts';
import { NotFoundError } from '@/db/errors';
import {
  annotateSessionPRs,
  calculateSessionVolume,
  detectSessionVolumePR,
  LOAD_EPSILON,
  roundTo,
  type PRType,
  type SessionRecord,
} from '@/training';
import type { WorkoutDetail, WorkoutExerciseDetail } from '@/types/domain';
import type { AppSettings } from '@/types/settings';
import {
  evaluateSlotProgression,
  kgToDisplay,
  toDisplaySessions,
  type SlotProgression,
} from './insights';

/** Completed sets of a workout exercise as an engine session in the display unit. */
export function toSession(
  workout: Pick<WorkoutDetail, 'id' | 'startedAt'>,
  exercise: WorkoutExerciseDetail,
  settings: AppSettings,
): SessionRecord {
  return {
    workoutId: workout.id,
    date: workout.startedAt,
    sets: exercise.sets
      .filter((set) => set.completedAt !== null && set.weight !== null && set.reps !== null)
      .map((set) => ({
        weight: kgToDisplay(set.weight, settings) ?? 0,
        reps: set.reps ?? 0,
        rir: set.rir,
        isWarmup: set.isWarmup,
      })),
  };
}

export interface ExerciseLiveContext {
  workoutExerciseId: string;
  /** Sets of the most recent earlier session (display unit), for the "previous" column. */
  previous: ExerciseSession | null;
  /** All earlier sessions, oldest first (display unit), for PR detection. */
  history: ExerciseSession[];
  progression: SlotProgression | null;
}

/**
 * Per-exercise context for the workout screen: previous performance, earlier history and the
 * progression status of program slots, all judged without the workout itself.
 */
export async function getWorkoutLiveContext(
  exec: SqlExecutor,
  workout: WorkoutDetail,
  settings: AppSettings,
): Promise<Map<string, ExerciseLiveContext>> {
  const contexts = new Map<string, ExerciseLiveContext>();
  const historyByExercise = new Map<string, ExerciseSession[]>();
  for (const exercise of workout.exercises) {
    let history = historyByExercise.get(exercise.exerciseId);
    if (!history) {
      history = toDisplaySessions(
        await getExerciseSessions(exec, exercise.exerciseId, {
          before: workout.startedAt,
          excludeWorkoutId: workout.id,
        }),
        settings,
      ).reverse();
      historyByExercise.set(exercise.exerciseId, history);
    }
    let progression: SlotProgression | null = null;
    if (exercise.programExerciseId) {
      try {
        const slot = await getProgramExerciseDetail(exec, exercise.programExerciseId);
        progression = await evaluateSlotProgression(exec, slot, settings, {
          excludeWorkoutId: workout.id,
        });
      } catch (error) {
        // The program slot may have been deleted after the workout started.
        if (!(error instanceof NotFoundError)) throw error;
      }
    }
    contexts.set(exercise.id, {
      workoutExerciseId: exercise.id,
      previous: history.at(-1) ?? null,
      history,
      progression,
    });
  }
  return contexts;
}

/** PR types per set of a workout exercise (same order as `exercise.sets`). */
export function prFlagsForExercise(
  workout: Pick<WorkoutDetail, 'id' | 'startedAt'>,
  exercise: WorkoutExerciseDetail,
  history: readonly SessionRecord[],
  settings: AppSettings,
): PRType[][] {
  const completed = exercise.sets.map(
    (set) => set.completedAt !== null && set.weight !== null && set.reps !== null,
  );
  const session = toSession(workout, exercise, settings);
  const annotations = annotateSessionPRs(history, session, settings.e1rmFormula);
  const flags: PRType[][] = [];
  let cursor = 0;
  for (const isCompleted of completed) {
    flags.push(isCompleted ? (annotations[cursor++] ?? []) : []);
  }
  return flags;
}

export interface ExerciseSummary {
  workoutExerciseId: string;
  exerciseId: string;
  name: string;
  workingSets: number;
  tonnage: number;
  bestSet: { weight: number; reps: number } | null;
  prs: { setNumber: number; types: PRType[]; weight: number; reps: number }[];
  volumePR: boolean;
}

export interface WorkoutReview {
  workout: WorkoutDetail;
  durationMinutes: number;
  workingSets: number;
  /** Display unit. */
  tonnage: number;
  exercises: ExerciseSummary[];
  prCount: number;
}

export async function getWorkoutReview(
  exec: SqlExecutor,
  workoutId: string,
  settings: AppSettings,
): Promise<WorkoutReview> {
  const workout = await getWorkoutDetail(exec, workoutId);
  const contexts = await getWorkoutLiveContext(exec, workout, settings);
  const exercises: ExerciseSummary[] = [];
  let workingSets = 0;
  let tonnage = 0;
  let prCount = 0;
  for (const exercise of workout.exercises) {
    const history = contexts.get(exercise.id)?.history ?? [];
    const session = toSession(workout, exercise, settings);
    const volume = calculateSessionVolume(session);
    const flags = prFlagsForExercise(workout, exercise, history, settings);
    const prs = exercise.sets.flatMap((set, index) =>
      (flags[index]?.length ?? 0) > 0
        ? [
            {
              setNumber: set.setNumber,
              types: flags[index]!,
              weight: kgToDisplay(set.weight, settings) ?? 0,
              reps: set.reps ?? 0,
            },
          ]
        : [],
    );
    let bestSet: ExerciseSummary['bestSet'] = null;
    for (const set of session.sets) {
      if (set.isWarmup || set.reps === 0) continue;
      if (
        bestSet === null ||
        set.weight > bestSet.weight ||
        (set.weight === bestSet.weight && set.reps > bestSet.reps)
      ) {
        bestSet = { weight: set.weight, reps: set.reps };
      }
    }
    workingSets += volume.workingSets;
    tonnage += volume.tonnage;
    prCount += prs.length;
    exercises.push({
      workoutExerciseId: exercise.id,
      exerciseId: exercise.exerciseId,
      name: exercise.exercise.name,
      workingSets: volume.workingSets,
      tonnage: volume.tonnage,
      bestSet,
      prs,
      volumePR: volume.tonnage > 0 && detectSessionVolumePR(history, session),
    });
  }
  const end = workout.completedAt ?? Date.now();
  return {
    workout,
    durationMinutes: Math.max(0, Math.round((end - workout.startedAt) / 60_000)),
    workingSets,
    tonnage: roundTo(tonnage, 0),
    exercises,
    prCount,
  };
}

export interface ProgressionUpdate {
  programExerciseId: string;
  exerciseName: string;
  fromKg: number | null;
  toKg: number;
  action: SlotProgression['suggestion']['action'];
  explanation: string;
}

/**
 * Target changes the progression rules call for after a finished workout: load increases,
 * deloads, and first targets for slots that had none.
 */
export async function getProgressionUpdates(
  exec: SqlExecutor,
  workoutId: string,
  settings: AppSettings,
): Promise<ProgressionUpdate[]> {
  const workout = await getWorkoutDetail(exec, workoutId);
  const updates: ProgressionUpdate[] = [];
  const seen = new Set<string>();
  for (const exercise of workout.exercises) {
    const slotId = exercise.programExerciseId;
    if (!slotId || seen.has(slotId)) continue;
    seen.add(slotId);
    let progression: SlotProgression;
    try {
      progression = await evaluateSlotProgression(
        exec,
        await getProgramExerciseDetail(exec, slotId),
        settings,
      );
    } catch (error) {
      if (error instanceof NotFoundError) continue;
      throw error;
    }
    const { suggestion, suggestedLoadKg, targetWeightKg } = progression;
    if (
      suggestedLoadKg === null ||
      suggestion.action === 'manual' ||
      suggestion.action === 'no_data'
    )
      continue;
    const changes =
      targetWeightKg === null || Math.abs(suggestedLoadKg - targetWeightKg) > LOAD_EPSILON;
    if (!changes) continue;
    updates.push({
      programExerciseId: slotId,
      exerciseName: exercise.exercise.name,
      fromKg: targetWeightKg,
      toKg: suggestedLoadKg,
      action: suggestion.action,
      explanation: suggestion.explanation,
    });
  }
  return updates;
}

export async function applyProgressionUpdates(
  exec: SqlExecutor,
  updates: readonly Pick<ProgressionUpdate, 'programExerciseId' | 'toKg'>[],
): Promise<void> {
  await exec.transaction(async (tx) => {
    for (const update of updates) {
      await updateProgramExercise(tx, update.programExerciseId, { targetWeight: update.toKg });
    }
  });
}
