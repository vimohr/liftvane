import { calculateEstimated1RM, isWorkingSet } from './e1rm';
import type { E1rmFormula, SessionRecord, SetRecord } from './types';
import { LOAD_EPSILON, roundTo } from './units';
import { calculateSessionVolume } from './volume';

export type PRType = 'weight' | 'reps' | 'e1rm';

export interface RecordEntry {
  value: number;
  weight: number;
  reps: number;
  date: number;
  workoutId: string;
}

export interface RepMax {
  reps: number;
  /** Heaviest load lifted for at least `reps` repetitions. */
  weight: number;
  date: number;
  workoutId: string;
}

export interface PersonalRecords {
  heaviestWeight: RecordEntry | null;
  bestE1RM: RecordEntry | null;
  mostReps: RecordEntry | null;
  bestSessionVolume: { value: number; date: number; workoutId: string } | null;
  repMaxes: RepMax[];
}

const sortByDate = (sessions: readonly SessionRecord[]): SessionRecord[] =>
  [...sessions].sort((a, b) => a.date - b.date);

/** Maximum without spreading into Math.max, which overflows the stack for very long arrays. */
function maxOf(values: readonly number[]): number {
  let max = -Infinity;
  for (const value of values) if (value > max) max = value;
  return max;
}

/**
 * All-time records for one exercise. On ties the earliest performance holds the record.
 * `maxRepMax` bounds the rep-max table (1RM ... NRM).
 */
export function computePersonalRecords(
  sessions: readonly SessionRecord[],
  formula: E1rmFormula = 'epley',
  maxRepMax = 12,
): PersonalRecords {
  let heaviestWeight: RecordEntry | null = null;
  let bestE1RM: RecordEntry | null = null;
  let mostReps: RecordEntry | null = null;
  let bestSessionVolume: PersonalRecords['bestSessionVolume'] = null;
  const repMaxes = new Map<number, RepMax>();

  for (const session of sortByDate(sessions)) {
    for (const set of session.sets) {
      if (!isWorkingSet(set)) continue;
      const base = {
        weight: set.weight,
        reps: set.reps,
        date: session.date,
        workoutId: session.workoutId,
      };
      if (
        set.weight > 0 &&
        (heaviestWeight === null || set.weight > heaviestWeight.value + LOAD_EPSILON)
      ) {
        heaviestWeight = { ...base, value: set.weight };
      }
      const e1rm = roundTo(calculateEstimated1RM(set.weight, set.reps, formula));
      if (e1rm > 0 && (bestE1RM === null || e1rm > bestE1RM.value + LOAD_EPSILON)) {
        bestE1RM = { ...base, value: e1rm };
      }
      if (mostReps === null || set.reps > mostReps.value) {
        mostReps = { ...base, value: set.reps };
      }
      if (set.weight > 0) {
        for (let reps = 1; reps <= Math.min(set.reps, maxRepMax); reps += 1) {
          const current = repMaxes.get(reps);
          if (current === undefined || set.weight > current.weight + LOAD_EPSILON) {
            repMaxes.set(reps, {
              reps,
              weight: set.weight,
              date: session.date,
              workoutId: session.workoutId,
            });
          }
        }
      }
    }
    const volume = calculateSessionVolume(session).tonnage;
    if (
      volume > 0 &&
      (bestSessionVolume === null || volume > bestSessionVolume.value + LOAD_EPSILON)
    ) {
      bestSessionVolume = { value: volume, date: session.date, workoutId: session.workoutId };
    }
  }

  return {
    heaviestWeight,
    bestE1RM,
    mostReps,
    bestSessionVolume,
    repMaxes: [...repMaxes.values()].sort((a, b) => a.reps - b.reps),
  };
}

/** Heavier than every earlier working set. Requires earlier history. */
export function detectWeightPR(prior: readonly SetRecord[], candidate: SetRecord): boolean {
  const working = prior.filter(isWorkingSet);
  if (working.length === 0 || !isWorkingSet(candidate) || !(candidate.weight > 0)) return false;
  const heaviest = maxOf(working.map((set) => set.weight));
  return candidate.weight > heaviest + LOAD_EPSILON;
}

/**
 * Not matched by any earlier working set: no earlier set had both at least this load and at least
 * this many reps. Requires earlier history.
 */
export function detectRepPR(prior: readonly SetRecord[], candidate: SetRecord): boolean {
  const working = prior.filter(isWorkingSet);
  if (working.length === 0 || !isWorkingSet(candidate)) return false;
  return !working.some(
    (set) => set.weight >= candidate.weight - LOAD_EPSILON && set.reps >= candidate.reps,
  );
}

export function detectEstimated1RMPR(
  prior: readonly SetRecord[],
  candidate: SetRecord,
  formula: E1rmFormula = 'epley',
): boolean {
  const working = prior.filter(isWorkingSet);
  if (working.length === 0 || !isWorkingSet(candidate)) return false;
  const candidateE1rm = calculateEstimated1RM(candidate.weight, candidate.reps, formula);
  if (!(candidateE1rm > 0)) return false;
  const best = maxOf(working.map((set) => calculateEstimated1RM(set.weight, set.reps, formula)));
  return candidateE1rm > best + LOAD_EPSILON;
}

/** PR types for one set. A weight PR subsumes the rep PR it necessarily is. */
export function detectSetPRs(
  prior: readonly SetRecord[],
  candidate: SetRecord,
  formula: E1rmFormula = 'epley',
): PRType[] {
  const types: PRType[] = [];
  if (detectWeightPR(prior, candidate)) {
    types.push('weight');
  } else if (detectRepPR(prior, candidate)) {
    types.push('reps');
  }
  if (detectEstimated1RMPR(prior, candidate, formula)) types.push('e1rm');
  return types;
}

/**
 * PR types for each set of `session`, judged against all earlier sessions and the earlier sets of
 * the same session (so two consecutive heavier sets can both be PRs).
 */
export function annotateSessionPRs(
  priorSessions: readonly SessionRecord[],
  session: SessionRecord,
  formula: E1rmFormula = 'epley',
): PRType[][] {
  const history: SetRecord[] = priorSessions
    .filter((prior) => prior.workoutId !== session.workoutId && prior.date <= session.date)
    .flatMap((prior) => prior.sets.filter(isWorkingSet));
  // Without earlier sessions every set would count as a record, which carries no information.
  if (history.length === 0) return session.sets.map(() => []);
  return session.sets.map((set) => {
    if (!isWorkingSet(set)) return [];
    const types = detectSetPRs(history, set, formula);
    history.push(set);
    return types;
  });
}

export function detectSessionVolumePR(
  priorSessions: readonly SessionRecord[],
  session: SessionRecord,
): boolean {
  const previous = priorSessions.map((prior) => calculateSessionVolume(prior).tonnage);
  if (previous.length === 0) return false;
  return calculateSessionVolume(session).tonnage > maxOf(previous) + LOAD_EPSILON;
}
