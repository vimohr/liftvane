import {
  effortLabel,
  effortToRir,
  effortValue,
  parseNumberInput,
  setNumberLabels,
  weightValue,
} from '@/app/format';
import { ValidationError } from '@/db/errors';
import { newId } from '@/db/ids';
import type { WorkoutEdit } from '@/db/repositories/workouts';
import { toKg, toLocalDateString } from '@/training';
import type { Exercise, WorkoutDetail, WorkoutSet } from '@/types/domain';
import type { AppSettings } from '@/types/settings';

/** Field values as typed, in the display unit and effort scale. `id` is null for new entries. */
export interface SetDraft {
  key: string;
  id: string | null;
  weight: string;
  reps: string;
  effort: string;
  isWarmup: boolean;
}

export interface ExerciseDraft {
  key: string;
  id: string | null;
  exercise: Exercise;
  sets: SetDraft[];
}

export interface WorkoutDraft {
  name: string;
  /** Local time in the format of a `datetime-local` input. */
  start: string;
  minutes: string;
  exercises: ExerciseDraft[];
}

const MINUTE_MS = 60_000;

export function toDateTimeInput(time: number): string {
  const date = new Date(time);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${toLocalDateString(time)}T${hours}:${minutes}`;
}

function setFields(set: WorkoutSet, settings: AppSettings) {
  return {
    weight: weightValue(set.weight, settings),
    reps: set.reps === null ? '' : String(set.reps),
    effort: effortValue(set.rir, settings),
  };
}

const durationOf = (workout: WorkoutDetail) =>
  (workout.completedAt ?? workout.startedAt) - workout.startedAt;

const minutesOf = (workout: WorkoutDetail) => String(Math.round(durationOf(workout) / MINUTE_MS));

export function draftFromWorkout(workout: WorkoutDetail, settings: AppSettings): WorkoutDraft {
  return {
    name: workout.name,
    start: toDateTimeInput(workout.startedAt),
    minutes: minutesOf(workout),
    exercises: workout.exercises.map(({ id, exercise, sets }) => ({
      key: id,
      id,
      exercise,
      sets: sets.map((set) => ({
        key: set.id,
        id: set.id,
        ...setFields(set, settings),
        isWarmup: set.isWarmup,
      })),
    })),
  };
}

/** A new set, filled in like the one above it. */
export function newSetDraft(above?: SetDraft): SetDraft {
  const { weight = '', reps = '', effort = '', isWarmup = false } = above ?? {};
  return { key: newId(), id: null, weight, reps, effort, isWarmup };
}

export function newExerciseDraft(exercise: Exercise): ExerciseDraft {
  return { key: newId(), id: null, exercise, sets: [newSetDraft()] };
}

function parseSet(
  set: SetDraft,
  original: WorkoutSet | undefined,
  exercise: Exercise,
  settings: AppSettings,
  where: string,
): WorkoutEdit['exercises'][number]['sets'][number] {
  const unloaded = exercise.equipment === 'bodyweight' || exercise.equipment === 'band';
  const typedWeight = parseNumberInput(set.weight);
  const weight = typedWeight === null && unloaded ? 0 : typedWeight;
  const reps = parseNumberInput(set.reps);
  const effort = parseNumberInput(set.effort);
  if (weight === null || weight === 'invalid') {
    throw new ValidationError(`${where}: enter the weight in ${settings.units}.`);
  }
  if (reps === null || reps === 'invalid' || !Number.isInteger(reps) || reps < 1) {
    throw new ValidationError(`${where}: enter a whole number of reps.`);
  }
  if (effort === 'invalid' || (effort !== null && effort > 10)) {
    throw new ValidationError(`${where}: ${effortLabel(settings)} must be between 0 and 10.`);
  }
  // The fields show rounded values, so an untouched field keeps the stored one.
  const shown = original && setFields(original, settings);
  return {
    id: set.id,
    weight:
      original && original.weight !== null && shown?.weight === set.weight
        ? original.weight
        : toKg(weight, settings.units),
    reps,
    rir:
      original && shown?.effort === set.effort
        ? original.rir
        : effort === null
          ? null
          : effortToRir(effort, settings),
    isWarmup: set.isWarmup,
  };
}

/** Converts the typed values; throws a ValidationError that names the first field to correct. */
export function parseWorkoutDraft(
  draft: WorkoutDraft,
  workout: WorkoutDetail,
  settings: AppSettings,
): WorkoutEdit {
  // The inputs have a precision of one minute, so untouched ones keep the stored times.
  const startedAt =
    draft.start === toDateTimeInput(workout.startedAt)
      ? workout.startedAt
      : new Date(draft.start).getTime();
  if (Number.isNaN(startedAt)) throw new ValidationError('Enter the date and time of the workout.');
  const minutes = parseNumberInput(draft.minutes);
  if (minutes === null || minutes === 'invalid') {
    throw new ValidationError('Enter the duration in minutes.');
  }
  const duration =
    draft.minutes === minutesOf(workout) ? durationOf(workout) : Math.round(minutes * MINUTE_MS);
  const originals = new Map(
    workout.exercises.flatMap(({ sets }) => sets.map((set) => [set.id, set] as const)),
  );
  return {
    name: draft.name,
    startedAt,
    completedAt: startedAt + duration,
    exercises: draft.exercises.map(({ id, exercise, sets }) => {
      const labels = setNumberLabels(sets);
      return {
        id,
        exerciseId: exercise.id,
        sets: sets.map((set, index) => {
          const label = set.isWarmup ? 'warm-up set' : `set ${labels[index]}`;
          return parseSet(
            set,
            set.id === null ? undefined : originals.get(set.id),
            exercise,
            settings,
            `${exercise.name}, ${label}`,
          );
        }),
      };
    }),
  };
}
