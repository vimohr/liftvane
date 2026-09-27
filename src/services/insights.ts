import type { SqlExecutor } from '@/db/driver';
import { getExercise } from '@/db/repositories/exercises';
import {
  getExerciseSessions,
  getMuscleSessions,
  getProgramSlotSessions,
  type ExerciseSession,
} from '@/db/repositories/history';
import { findActiveProgramSlots, getProgramExerciseDetail } from '@/db/repositories/programs';
import {
  addDays,
  annotateSessionPRs,
  calculateDaysSinceLastExposure,
  calculateExerciseFrequency,
  calculateMuscleSetVolume,
  calculateSessionVolume,
  calculateWeeklyVolume,
  computePersonalRecords,
  DAY_MS,
  fromKg,
  getProgressionSuggestion,
  getRecentPerformanceTrend,
  roundTo,
  sessionBestE1RM,
  startOfWeek,
  toKg,
  type ExerciseFrequency,
  type PerformanceTrend,
  type PersonalRecords,
  type PRType,
  type ProgressionSuggestion,
  type WeeklyVolume,
} from '@/training';
import type { Exercise, ProgramExerciseDetail } from '@/types/domain';
import { defaultIncrement, type AppSettings } from '@/types/settings';

/** Converts stored kg loads to the display unit, rounded to 0.01 to remove conversion noise. */
export function toDisplaySessions<T extends ExerciseSession>(
  sessions: readonly T[],
  settings: AppSettings,
): T[] {
  if (settings.units === 'kg') return [...sessions];
  return sessions.map((session) => ({
    ...session,
    sets: session.sets.map((set) => ({
      ...set,
      weight: roundTo(fromKg(set.weight, settings.units), 2),
    })),
  }));
}

export function kgToDisplay(valueKg: number | null, settings: AppSettings): number | null {
  return valueKg === null ? null : roundTo(fromKg(valueKg, settings.units), 2);
}

export function displayToKg(value: number | null, settings: AppSettings): number | null {
  return value === null ? null : toKg(value, settings.units);
}

export interface SlotProgression {
  programExerciseId: string;
  programDayId: string;
  exercise: Exercise;
  prescription: { sets: number; minReps: number; maxReps: number; rir: number | null };
  /** Engine output in the display unit. */
  suggestion: ProgressionSuggestion;
  currentLoadKg: number | null;
  suggestedLoadKg: number | null;
  /** Program target load in kg at the time of evaluation. */
  targetWeightKg: number | null;
}

/** Resolves the load increment for a slot in the display unit. */
export function incrementFor(slot: ProgramExerciseDetail, settings: AppSettings): number {
  const rule = slot.progressionRule;
  if (rule.type !== 'manual' && rule.increment !== null) {
    return roundTo(fromKg(rule.increment, settings.units), 2);
  }
  return defaultIncrement(settings, slot.exercise.equipment);
}

/** Runs the progression engine for one program slot using its logged exposures. */
export async function evaluateSlotProgression(
  exec: SqlExecutor,
  slot: ProgramExerciseDetail,
  settings: AppSettings,
  { excludeWorkoutId }: { excludeWorkoutId?: string } = {},
): Promise<SlotProgression> {
  const exposures = toDisplaySessions(
    await getProgramSlotSessions(exec, slot.id, { limit: 6, excludeWorkoutId }),
    settings,
  );
  const suggestion = getProgressionSuggestion({
    rule: slot.progressionRule,
    target: {
      sets: slot.targetSets,
      minReps: slot.minReps,
      maxReps: slot.maxReps,
      rir: slot.targetRir,
      weight: kgToDisplay(slot.targetWeight, settings),
    },
    exposures,
    increment: incrementFor(slot, settings),
    unitLabel: settings.units,
  });
  return {
    programExerciseId: slot.id,
    programDayId: slot.programDayId,
    exercise: slot.exercise,
    prescription: {
      sets: slot.targetSets,
      minReps: slot.minReps,
      maxReps: slot.maxReps,
      rir: slot.targetRir,
    },
    suggestion,
    currentLoadKg: displayToKg(suggestion.currentLoad, settings),
    suggestedLoadKg: displayToKg(suggestion.suggestedLoad, settings),
    targetWeightKg: slot.targetWeight,
  };
}

export interface ExerciseInsights {
  exercise: Exercise;
  /** Most recent first, display unit. */
  sessions: ExerciseSession[];
  records: PersonalRecords;
  trend: PerformanceTrend;
  frequency: ExerciseFrequency;
  daysSinceLast: number | null;
  weeklyVolume: WeeklyVolume[];
  /** Best e1RM per session, oldest first, display unit. */
  e1rmSeries: { date: number; e1rm: number; workoutId: string }[];
  slots: SlotProgression[];
}

export async function getExerciseInsights(
  exec: SqlExecutor,
  exerciseId: string,
  settings: AppSettings,
  {
    now = Date.now(),
    maxSessions = 200,
    volumeWeeks = 12,
  }: { now?: number; maxSessions?: number; volumeWeeks?: number } = {},
): Promise<ExerciseInsights> {
  const exercise = await getExercise(exec, exerciseId);
  const sessions = toDisplaySessions(
    await getExerciseSessions(exec, exerciseId, { limit: maxSessions }),
    settings,
  );
  const formula = settings.e1rmFormula;
  const slots = await Promise.all(
    (await findActiveProgramSlots(exec, exerciseId)).map(async (slot) =>
      evaluateSlotProgression(exec, await getProgramExerciseDetail(exec, slot.id), settings),
    ),
  );
  const e1rmSeries = [...sessions]
    .reverse()
    .map((session) => ({
      date: session.date,
      workoutId: session.workoutId,
      e1rm: sessionBestE1RM(session, formula),
    }))
    .filter(
      (point): point is { date: number; workoutId: string; e1rm: number } => point.e1rm !== null,
    )
    .map((point) => ({ ...point, e1rm: roundTo(point.e1rm, 1) }));
  return {
    exercise,
    sessions,
    records: computePersonalRecords(sessions, formula),
    trend: getRecentPerformanceTrend(sessions, { formula }),
    frequency: calculateExerciseFrequency(sessions, { now, windowDays: 28 }),
    daysSinceLast: calculateDaysSinceLastExposure(sessions, now),
    weeklyVolume: calculateWeeklyVolume(sessions, {
      now,
      weeks: volumeWeeks,
      weekStartsOn: settings.weekStartsOn,
    }),
    e1rmSeries,
    slots,
  };
}

export interface PREvent {
  exerciseId: string;
  exerciseName: string;
  workoutId: string;
  date: number;
  types: PRType[];
  /** Display unit. */
  weight: number;
  reps: number;
}

/** Personal records set during the last `days` days, newest first. */
export async function getRecentPRs(
  exec: SqlExecutor,
  settings: AppSettings,
  { days = 14, now = Date.now() }: { days?: number; now?: number } = {},
): Promise<PREvent[]> {
  const since = now - days * DAY_MS;
  const recent = await getMuscleSessions(exec, { since });
  const exerciseIds = [...new Set(recent.map((session) => session.exerciseId))];
  const events: PREvent[] = [];
  for (const exerciseId of exerciseIds) {
    const exercise = await getExercise(exec, exerciseId);
    const history = toDisplaySessions(
      await getExerciseSessions(exec, exerciseId),
      settings,
    ).reverse();
    for (const [index, session] of history.entries()) {
      if (session.date < since) continue;
      const annotations = annotateSessionPRs(
        history.slice(0, index),
        session,
        settings.e1rmFormula,
      );
      // Report the strongest PR set of the session only, to keep the list readable.
      let best: PREvent | null = null;
      for (const [setIndex, types] of annotations.entries()) {
        if (types.length === 0) continue;
        const set = session.sets[setIndex]!;
        const candidate: PREvent = {
          exerciseId,
          exerciseName: exercise.name,
          workoutId: session.workoutId,
          date: session.date,
          types,
          weight: set.weight,
          reps: set.reps,
        };
        if (best === null || types.length > best.types.length || set.weight > best.weight)
          best = candidate;
      }
      if (best) events.push(best);
    }
  }
  return events.sort((a, b) => b.date - a.date);
}

export interface PeriodTotals {
  workouts: number;
  workingSets: number;
  /** Display unit. */
  tonnage: number;
}

export interface WeekComparison {
  thisWeek: PeriodTotals;
  lastWeek: PeriodTotals;
}

function totals(sessions: readonly ExerciseSession[]): PeriodTotals {
  const workouts = new Set(sessions.map((session) => session.workoutId)).size;
  let workingSets = 0;
  let tonnage = 0;
  for (const session of sessions) {
    const volume = calculateSessionVolume(session);
    workingSets += volume.workingSets;
    tonnage += volume.tonnage;
  }
  return { workouts, workingSets, tonnage: roundTo(tonnage, 0) };
}

export async function getWeekComparison(
  exec: SqlExecutor,
  settings: AppSettings,
  now = Date.now(),
): Promise<WeekComparison> {
  const thisWeekStart = startOfWeek(now, settings.weekStartsOn);
  const lastWeekStart = startOfWeek(addDays(thisWeekStart, -7), settings.weekStartsOn);
  const sessions = toDisplaySessions(
    await getMuscleSessions(exec, { since: lastWeekStart }),
    settings,
  );
  return {
    thisWeek: totals(sessions.filter((session) => session.date >= thisWeekStart)),
    lastWeek: totals(sessions.filter((session) => session.date < thisWeekStart)),
  };
}

export interface MuscleVolumeWeek {
  weekStart: number;
  sets: Record<string, number>;
}

/** Weekly working sets per muscle (secondary muscles count half), oldest week first. */
export async function getWeeklyMuscleVolume(
  exec: SqlExecutor,
  settings: AppSettings,
  { weeks = 4, now = Date.now() }: { weeks?: number; now?: number } = {},
): Promise<MuscleVolumeWeek[]> {
  const lastWeekStart = startOfWeek(now, settings.weekStartsOn);
  const firstWeekStart = startOfWeek(
    addDays(lastWeekStart, -7 * (weeks - 1)),
    settings.weekStartsOn,
  );
  const sessions = await getMuscleSessions(exec, { since: firstWeekStart });
  const result: MuscleVolumeWeek[] = [];
  for (let index = 0; index < weeks; index += 1) {
    const weekStart = startOfWeek(addDays(firstWeekStart, 7 * index), settings.weekStartsOn);
    const weekEnd = startOfWeek(addDays(weekStart, 7), settings.weekStartsOn);
    result.push({
      weekStart,
      sets: calculateMuscleSetVolume(
        sessions.filter((session) => session.date >= weekStart && session.date < weekEnd),
      ),
    });
  }
  return result;
}
