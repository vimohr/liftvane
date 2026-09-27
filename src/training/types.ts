import { z } from 'zod';

/**
 * One completed set. Engine functions are unit-agnostic: callers pass all weights of one call in
 * the same unit (the app uses the user's display unit).
 */
export interface SetRecord {
  weight: number;
  reps: number;
  /** Reps in reserve; null when not logged. */
  rir: number | null;
  isWarmup: boolean;
}

/** All completed sets of one exercise within one workout. */
export interface SessionRecord {
  workoutId: string;
  /** Workout start time in epoch milliseconds. */
  date: number;
  sets: SetRecord[];
}

export type E1rmFormula = 'epley' | 'brzycki';

export const deloadRuleSchema = z.object({
  /** Consecutive failed exposures that trigger a deload. */
  afterFailures: z.number().int().min(1).max(10),
  /** Fractional load reduction, e.g. 0.1 for 10 %. */
  percent: z.number().min(0.01).max(0.5),
});

export const progressionRuleSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('double_progression'),
    /** Load increment in kg; null uses the default for the exercise's equipment. */
    increment: z.number().positive().nullable(),
    /** Consecutive successful exposures required before adding load. */
    requiredSuccesses: z.number().int().min(1).max(5),
    deload: deloadRuleSchema.nullable(),
  }),
  z.object({
    type: z.literal('linear'),
    increment: z.number().positive().nullable(),
    deload: deloadRuleSchema.nullable(),
  }),
  z.object({
    type: z.literal('manual'),
  }),
]);

export type DeloadRule = z.infer<typeof deloadRuleSchema>;
export type ProgressionRule = z.infer<typeof progressionRuleSchema>;
export type ProgressionRuleType = ProgressionRule['type'];

export const DEFAULT_PROGRESSION_RULE: ProgressionRule = {
  type: 'double_progression',
  increment: null,
  requiredSuccesses: 1,
  deload: { afterFailures: 3, percent: 0.1 },
};

/** Prescription for one program exercise, in the same unit as the session weights. */
export interface ProgressionTarget {
  sets: number;
  minReps: number;
  maxReps: number;
  rir: number | null;
  weight: number | null;
}
