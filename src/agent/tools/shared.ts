import type { SqlExecutor } from '@/db/driver';
import { getExercise, listExercises, searchExercises } from '@/db/repositories/exercises';
import { getExerciseUsage } from '@/db/repositories/history';
import { NotFoundError } from '@/db/errors';
import {
  describeProgressionRule,
  formatNumber,
  fromKg,
  isWorkingSet,
  roundTo,
  toLocalDateString,
  type SetRecord,
} from '@/training';
import type { Exercise, ProgramExerciseDetail } from '@/types/domain';
import type { AppSettings } from '@/types/settings';
import { incrementFor } from '@/services/insights';
import { ToolError } from './types';

export const isoDate = (time: number) => toLocalDateString(time);

/** Compact set notation for the model: "80x8@2" (load x reps @ RIR), "W40x10" for warm-ups. */
export function compactSet(set: SetRecord): string {
  const effort = set.rir === null ? '' : `@${formatNumber(set.rir, 1)}`;
  return `${set.isWarmup ? 'W' : ''}${formatNumber(set.weight)}x${set.reps}${effort}`;
}

export function compactWorkingSets(sets: readonly SetRecord[]): string[] {
  return sets.filter(isWorkingSet).map(compactSet);
}

export const loadInUnit = (valueKg: number | null, settings: AppSettings): number | null =>
  valueKg === null ? null : roundTo(fromKg(valueKg, settings.units), 2);

export interface ResolvedExercise {
  exercise: Exercise;
  /** Other plausible matches, so the model can correct a wrong guess. */
  alternatives: string[];
}

/** Finds an exercise by id or free-text name; frequently trained exercises win ties. */
export async function resolveExercise(
  exec: SqlExecutor,
  reference: string,
): Promise<ResolvedExercise> {
  const trimmed = reference.trim();
  try {
    return { exercise: await getExercise(exec, trimmed), alternatives: [] };
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
  }
  const [exercises, usage] = await Promise.all([listExercises(exec), getExerciseUsage(exec)]);
  const boost = new Map([...usage.values()].map((entry) => [entry.exerciseId, entry.sessions]));
  const matches = searchExercises(exercises, trimmed, 4, boost);
  const [first, ...rest] = matches;
  if (!first) {
    throw new ToolError(
      `No exercise matches "${trimmed}". Call search_exercises to find the exact name.`,
    );
  }
  return { exercise: first, alternatives: rest.map((exercise) => exercise.name) };
}

export function prescription(slot: ProgramExerciseDetail): string {
  const reps =
    slot.minReps === slot.maxReps ? `${slot.minReps}` : `${slot.minReps}-${slot.maxReps}`;
  return `${slot.targetSets}x${reps}${slot.targetRir === null ? '' : ` @RIR ${formatNumber(slot.targetRir, 1)}`}`;
}

export function ruleText(slot: ProgramExerciseDetail, settings: AppSettings): string {
  return describeProgressionRule(
    slot.progressionRule,
    `${formatNumber(incrementFor(slot, settings))} ${settings.units}`,
  );
}
