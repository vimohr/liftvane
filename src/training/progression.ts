import { isWorkingSet } from './e1rm';
import type {
  ProgressionRule,
  ProgressionRuleType,
  ProgressionTarget,
  SessionRecord,
  SetRecord,
} from './types';
import { formatNumber, LOAD_EPSILON, roundTo, roundToStep } from './units';

export type ProgressionAction = 'increase_load' | 'hold' | 'deload' | 'no_data' | 'manual';

/**
 * - `success`: enough sets at the load reached the rule's success reps with acceptable effort.
 * - `in_range`: enough sets at the load reached the bottom of the range, but not the success
 *   criterion.
 * - `failure`: fewer than the required sets reached the bottom of the range at the load.
 * - `below_load`: no working set used the evaluated load (e.g. an intentional lighter day).
 */
export type ExposureOutcome = 'success' | 'in_range' | 'failure' | 'below_load';

export interface ExposureEvaluation {
  workoutId: string;
  date: number;
  outcome: ExposureOutcome;
  setsAtLoad: number;
  setsAtSuccessReps: number;
  setsInRange: number;
  /** True when a set counted toward success had no RIR logged. */
  rirMissing: boolean;
}

export interface ProgressionInput {
  rule: ProgressionRule;
  target: ProgressionTarget;
  /** Sessions of this program slot in any order; only the most recent `maxExposures` are used. */
  exposures: readonly SessionRecord[];
  /**
   * Load step in the unit of the weights. Callers resolve it from the rule's own increment or the
   * equipment default, because the rule stores its increment in kg.
   */
  increment: number;
  unitLabel?: string;
  maxExposures?: number;
}

export interface ProgressionSuggestion {
  ruleType: ProgressionRuleType;
  action: ProgressionAction;
  currentLoad: number | null;
  suggestedLoad: number | null;
  increment: number | null;
  requiredSuccesses: number;
  consecutiveSuccesses: number;
  consecutiveFailures: number;
  /** Evaluated exposures, most recent first. */
  exposures: ExposureEvaluation[];
  /** Deterministic, human-readable reason for the suggestion. */
  explanation: string;
}

const DEFAULT_MAX_EXPOSURES = 6;

function effortAcceptable(set: SetRecord, targetRir: number | null): boolean {
  if (targetRir === null || set.rir === null) return true;
  return set.rir >= targetRir - LOAD_EPSILON;
}

/** Reps that count as a successful set: the top of the range for double progression, the bottom for linear. */
function successReps(rule: ProgressionRule, target: ProgressionTarget): number {
  return rule.type === 'linear' ? target.minReps : target.maxReps;
}

export function evaluateExposure(
  session: SessionRecord,
  load: number,
  target: ProgressionTarget,
  rule: ProgressionRule,
): ExposureEvaluation {
  const atLoad = session.sets.filter(
    (set) => isWorkingSet(set) && set.weight >= load - LOAD_EPSILON,
  );
  const inRange = atLoad.filter((set) => set.reps >= target.minReps);
  const needed = successReps(rule, target);
  const atSuccess = atLoad.filter((set) => set.reps >= needed && effortAcceptable(set, target.rir));
  let outcome: ExposureOutcome;
  if (atLoad.length === 0) outcome = 'below_load';
  else if (atSuccess.length >= target.sets) outcome = 'success';
  else if (inRange.length >= target.sets) outcome = 'in_range';
  else outcome = 'failure';
  return {
    workoutId: session.workoutId,
    date: session.date,
    outcome,
    setsAtLoad: atLoad.length,
    setsAtSuccessReps: atSuccess.length,
    setsInRange: inRange.length,
    rirMissing: target.rir !== null && atSuccess.some((set) => set.rir === null),
  };
}

/** The load used for the most working sets in a session (ties go to the heavier load). */
export function inferWorkingLoad(session: SessionRecord): number | null {
  const counts = new Map<number, number>();
  for (const set of session.sets) {
    if (!isWorkingSet(set)) continue;
    const load = roundTo(set.weight, 3);
    counts.set(load, (counts.get(load) ?? 0) + 1);
  }
  let best: { load: number; count: number } | null = null;
  for (const [load, count] of counts) {
    if (best === null || count > best.count || (count === best.count && load > best.load)) {
      best = { load, count };
    }
  }
  return best?.load ?? null;
}

function countLeading(
  evaluations: readonly ExposureEvaluation[],
  outcome: ExposureOutcome,
): number {
  let count = 0;
  for (const evaluation of evaluations) {
    if (evaluation.outcome !== outcome) break;
    count += 1;
  }
  return count;
}

/**
 * Deterministic progression decision for one program exercise.
 *
 * Double progression: once every required working set reaches the top of the rep range at or above
 * the target RIR for `requiredSuccesses` consecutive exposures, the load increases by one
 * increment. Linear progression does the same after a single exposure in which every set reaches
 * the bottom of the range. With a deload rule, `afterFailures` consecutive exposures below the
 * bottom of the range reduce the load by `percent`, rounded to the increment.
 */
export function getProgressionSuggestion(input: ProgressionInput): ProgressionSuggestion {
  const { rule, target } = input;
  const unit = input.unitLabel ? ` ${input.unitLabel}` : '';
  const fmt = (value: number) => `${formatNumber(value)}${unit}`;
  const sessions = [...input.exposures]
    .sort((a, b) => b.date - a.date)
    .slice(0, input.maxExposures ?? DEFAULT_MAX_EXPOSURES);
  const latest = sessions[0];
  const currentLoad = target.weight ?? (latest ? inferWorkingLoad(latest) : null);
  const increment = rule.type === 'manual' ? null : input.increment;
  const requiredSuccesses = rule.type === 'double_progression' ? rule.requiredSuccesses : 1;

  const base = {
    ruleType: rule.type,
    currentLoad,
    increment,
    requiredSuccesses,
  };

  if (rule.type === 'manual') {
    return {
      ...base,
      action: 'manual',
      suggestedLoad: currentLoad,
      consecutiveSuccesses: 0,
      consecutiveFailures: 0,
      exposures: [],
      explanation:
        'This exercise uses manual progression; the app does not change its load automatically.',
    };
  }

  if (currentLoad === null || latest === undefined) {
    return {
      ...base,
      action: 'no_data',
      suggestedLoad: currentLoad,
      consecutiveSuccesses: 0,
      consecutiveFailures: 0,
      exposures: [],
      explanation:
        currentLoad === null
          ? 'No sessions logged for this exercise yet and no target load is set. Log a session to establish a starting load.'
          : `No sessions logged for this exercise yet. Start at the target load of ${fmt(currentLoad)}.`,
    };
  }

  const evaluations = sessions.map((session) =>
    evaluateExposure(session, currentLoad, target, rule),
  );
  const consecutiveSuccesses = countLeading(evaluations, 'success');
  const consecutiveFailures = countLeading(evaluations, 'failure');
  const step = input.increment;
  const needed = successReps(rule, target);
  const effortClause = target.rir === null ? '' : ` at RIR ≥ ${formatNumber(target.rir)}`;
  const rangeLabel =
    rule.type === 'linear'
      ? `${needed} reps`
      : `${needed} reps (top of ${target.minReps}–${target.maxReps})`;
  const rirNote = evaluations
    .slice(0, Math.max(consecutiveSuccesses, 1))
    .some((evaluation) => evaluation.rirMissing)
    ? ' RIR was not logged for some sets; those sets were treated as meeting the effort target.'
    : '';
  const latestEvaluation = evaluations[0]!;

  if (consecutiveSuccesses >= requiredSuccesses) {
    const suggestedLoad = roundTo(currentLoad + step, 3);
    const window =
      requiredSuccesses === 1
        ? 'in the last session'
        : `in each of the last ${requiredSuccesses} sessions`;
    return {
      ...base,
      action: 'increase_load',
      suggestedLoad,
      consecutiveSuccesses,
      consecutiveFailures,
      exposures: evaluations,
      explanation:
        `${target.sets}/${target.sets} working sets reached ${rangeLabel}${effortClause} ${window} at ${fmt(currentLoad)}. ` +
        `Increase to ${fmt(suggestedLoad)} (+${fmt(step)}).${rirNote}`,
    };
  }

  if (rule.deload && consecutiveFailures >= rule.deload.afterFailures) {
    let suggestedLoad = roundToStep(currentLoad * (1 - rule.deload.percent), step);
    if (suggestedLoad >= currentLoad - LOAD_EPSILON) suggestedLoad = currentLoad - step;
    suggestedLoad = Math.max(0, roundTo(suggestedLoad, 3));
    return {
      ...base,
      action: 'deload',
      suggestedLoad,
      consecutiveSuccesses,
      consecutiveFailures,
      exposures: evaluations,
      explanation:
        `${consecutiveFailures} consecutive sessions at ${fmt(currentLoad)} without ${target.sets} sets of at least ${target.minReps} reps. ` +
        `Deload by ${formatNumber(rule.deload.percent * 100)} % to ${fmt(suggestedLoad)}.`,
    };
  }

  let explanation: string;
  switch (latestEvaluation.outcome) {
    case 'success': {
      const remaining = requiredSuccesses - consecutiveSuccesses;
      explanation =
        `The last ${consecutiveSuccesses === 1 ? 'session' : `${consecutiveSuccesses} sessions`} at ${fmt(currentLoad)} met the target ` +
        `(${target.sets} sets of ${rangeLabel}${effortClause}). Keep ${fmt(currentLoad)}; ` +
        `${remaining} more successful session${remaining === 1 ? '' : 's'} will add ${fmt(step)}.${rirNote}`;
      break;
    }
    case 'in_range':
      explanation =
        `Last session at ${fmt(currentLoad)}: ${latestEvaluation.setsAtSuccessReps}/${target.sets} sets reached ${rangeLabel}${effortClause}. ` +
        (rule.type === 'linear'
          ? `Keep ${fmt(currentLoad)} and repeat.`
          : `Keep ${fmt(currentLoad)} and add reps until every set reaches ${needed}.`);
      break;
    case 'failure': {
      const deloadNote = rule.deload
        ? ` A deload follows after ${rule.deload.afterFailures} consecutive misses (currently ${consecutiveFailures}).`
        : '';
      explanation =
        `Last session at ${fmt(currentLoad)}: only ${latestEvaluation.setsInRange}/${target.sets} sets reached the minimum of ${target.minReps} reps. ` +
        `Keep ${fmt(currentLoad)}.${deloadNote}`;
      break;
    }
    case 'below_load':
      explanation = `The last session used less than ${fmt(currentLoad)}. Keep the target at ${fmt(currentLoad)}.`;
      break;
  }

  return {
    ...base,
    action: 'hold',
    suggestedLoad: currentLoad,
    consecutiveSuccesses,
    consecutiveFailures,
    exposures: evaluations,
    explanation,
  };
}

export function describeProgressionRule(rule: ProgressionRule, incrementLabel: string): string {
  switch (rule.type) {
    case 'manual':
      return 'Manual: load changes only when you edit the target.';
    case 'linear':
      return (
        `Linear: add ${incrementLabel} after every session in which all sets reach the rep target.` +
        (rule.deload
          ? ` Deload ${formatNumber(rule.deload.percent * 100)} % after ${rule.deload.afterFailures} missed sessions.`
          : '')
      );
    case 'double_progression':
      return (
        `Double progression: add reps within the range; add ${incrementLabel} after ` +
        (rule.requiredSuccesses === 1
          ? 'a session'
          : `${rule.requiredSuccesses} consecutive sessions`) +
        ' with all sets at the top of the range and the target RIR.' +
        (rule.deload
          ? ` Deload ${formatNumber(rule.deload.percent * 100)} % after ${rule.deload.afterFailures} missed sessions.`
          : '')
      );
  }
}
