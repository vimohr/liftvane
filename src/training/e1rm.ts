import type { E1rmFormula, SessionRecord, SetRecord } from './types';

/**
 * Estimated one-repetition maximum.
 *
 * Epley: e1RM = w * (1 + r / 30). Brzycki: e1RM = w * 36 / (37 - r), defined for r < 37; beyond
 * that range the Epley value is returned. A single rep returns the lifted weight for both formulas.
 * Returns 0 for sets without load or reps (e.g. unloaded bodyweight sets).
 */
export function calculateEstimated1RM(
  weight: number,
  reps: number,
  formula: E1rmFormula = 'epley',
): number {
  if (!(weight > 0) || !(reps >= 1)) return 0;
  if (reps === 1) return weight;
  if (formula === 'brzycki' && reps < 37) {
    return (weight * 36) / (37 - reps);
  }
  return weight * (1 + reps / 30);
}

export function isWorkingSet(set: SetRecord): boolean {
  return !set.isWarmup && set.reps > 0;
}

/** The working set with the highest e1RM, or null if there is none with load. */
export function bestSetByE1RM(
  sets: readonly SetRecord[],
  formula: E1rmFormula = 'epley',
): { set: SetRecord; e1rm: number } | null {
  let best: { set: SetRecord; e1rm: number } | null = null;
  for (const set of sets) {
    if (!isWorkingSet(set)) continue;
    const e1rm = calculateEstimated1RM(set.weight, set.reps, formula);
    if (e1rm > 0 && (best === null || e1rm > best.e1rm)) {
      best = { set, e1rm };
    }
  }
  return best;
}

export function sessionBestE1RM(
  session: SessionRecord,
  formula: E1rmFormula = 'epley',
): number | null {
  return bestSetByE1RM(session.sets, formula)?.e1rm ?? null;
}
