import { describe, expect, it } from 'vitest';
import {
  describeProgressionRule,
  evaluateExposure,
  getProgressionSuggestion,
  inferWorkingLoad,
  type ProgressionInput,
} from '@/training/progression';
import type { ProgressionRule, ProgressionTarget } from '@/training/types';
import { session, set } from '../fixtures';

const doubleRule: ProgressionRule = {
  type: 'double_progression',
  increment: null,
  requiredSuccesses: 2,
  deload: { afterFailures: 3, percent: 0.1 },
};

const target: ProgressionTarget = { sets: 3, minReps: 6, maxReps: 8, rir: 2, weight: 80 };

function suggest(overrides: Partial<ProgressionInput>) {
  return getProgressionSuggestion({
    rule: doubleRule,
    target,
    exposures: [],
    increment: 2.5,
    unitLabel: 'kg',
    ...overrides,
  });
}

const top = () => [set(80, 8, 2), set(80, 8, 2), set(80, 8, 3)];

describe('getProgressionSuggestion: double progression', () => {
  it('adds one increment after the required consecutive top-of-range exposures', () => {
    const result = suggest({
      exposures: [session('2026-09-20', top()), session('2026-09-24', top())],
    });
    expect(result.action).toBe('increase_load');
    expect(result.currentLoad).toBe(80);
    expect(result.suggestedLoad).toBe(82.5);
    expect(result.consecutiveSuccesses).toBe(2);
    expect(result.explanation).toContain('Increase to 82.5 kg (+2.5 kg)');
    expect(result.explanation).toContain('each of the last 2 sessions');
  });

  it('holds the load when only some of the required exposures succeeded', () => {
    const result = suggest({
      exposures: [
        session('2026-09-20', [set(80, 8, 2), set(80, 7, 2), set(80, 7, 2)]),
        session('2026-09-24', top()),
      ],
    });
    expect(result.action).toBe('hold');
    expect(result.suggestedLoad).toBe(80);
    expect(result.consecutiveSuccesses).toBe(1);
    expect(result.explanation).toContain('1 more successful session will add 2.5 kg');
  });

  it('holds and asks for more reps when the latest exposure is within the range', () => {
    const result = suggest({
      exposures: [session('2026-09-24', [set(80, 8, 2), set(80, 8, 2), set(80, 7, 1)])],
    });
    expect(result.action).toBe('hold');
    expect(result.exposures[0]!.outcome).toBe('in_range');
    expect(result.explanation).toContain('2/3 sets reached 8 reps');
    expect(result.explanation).toContain('add reps until every set reaches 8');
  });

  it('does not count sets that were harder than the target RIR', () => {
    const grinding = [set(80, 8, 1), set(80, 8, 0), set(80, 8, 1)];
    const result = suggest({
      exposures: [session('2026-09-20', grinding), session('2026-09-24', grinding)],
    });
    expect(result.action).toBe('hold');
    expect(result.consecutiveSuccesses).toBe(0);
  });

  it('treats missing RIR as meeting the target and says so', () => {
    const noRir = [set(80, 8), set(80, 8), set(80, 8)];
    const result = suggest({
      exposures: [session('2026-09-20', noRir), session('2026-09-24', noRir)],
    });
    expect(result.action).toBe('increase_load');
    expect(result.exposures[0]!.rirMissing).toBe(true);
    expect(result.explanation).toContain('RIR was not logged');
  });

  it('counts sets performed above the target load', () => {
    const heavier = [set(82.5, 8, 2), set(82.5, 8, 2), set(82.5, 8, 2)];
    const result = suggest({
      exposures: [session('2026-09-20', heavier), session('2026-09-24', heavier)],
    });
    expect(result.action).toBe('increase_load');
    expect(result.suggestedLoad).toBe(82.5);
  });

  it('deloads after the configured number of consecutive failures', () => {
    const failed = [set(80, 5, 0), set(80, 4, 0), set(80, 4, 0)];
    const result = suggest({
      exposures: [
        session('2026-09-17', failed),
        session('2026-09-20', failed),
        session('2026-09-24', failed),
      ],
    });
    expect(result.action).toBe('deload');
    expect(result.consecutiveFailures).toBe(3);
    // 80 * 0.9 = 72, rounded to the 2.5 grid.
    expect(result.suggestedLoad).toBe(72.5);
    expect(result.explanation).toContain('Deload by 10 % to 72.5 kg');
  });

  it('holds with a deload warning before the failure threshold', () => {
    const failed = [set(80, 5), set(80, 5), set(80, 4)];
    const result = suggest({
      exposures: [session('2026-09-20', top()), session('2026-09-24', failed)],
    });
    expect(result.action).toBe('hold');
    expect(result.consecutiveFailures).toBe(1);
    expect(result.explanation).toContain('only 0/3 sets reached the minimum of 6 reps');
    expect(result.explanation).toContain('currently 1');
  });

  it('never deloads without a deload rule', () => {
    const failed = [set(80, 3), set(80, 3), set(80, 3)];
    const result = suggest({
      rule: { ...doubleRule, deload: null },
      exposures: [1, 2, 3, 4].map((day) => session(`2026-09-0${day}`, failed)),
    });
    expect(result.action).toBe('hold');
  });

  it('keeps the target when the latest session used a lighter load', () => {
    const result = suggest({
      exposures: [session('2026-09-24', [set(70, 8), set(70, 8), set(70, 8)])],
    });
    expect(result.action).toBe('hold');
    expect(result.exposures[0]!.outcome).toBe('below_load');
    expect(result.explanation).toContain('used less than 80 kg');
  });

  it('breaks a success streak at a lighter session', () => {
    const result = suggest({
      exposures: [
        session('2026-09-17', top()),
        session('2026-09-20', [set(70, 8), set(70, 8), set(70, 8)]),
        session('2026-09-24', top()),
      ],
    });
    expect(result.consecutiveSuccesses).toBe(1);
    expect(result.action).toBe('hold');
  });

  it('sorts exposures and respects the evaluation window', () => {
    const failed = [set(80, 5), set(80, 5), set(80, 5)];
    const result = suggest({
      maxExposures: 2,
      exposures: [
        session('2026-09-24', failed),
        session('2026-09-10', failed),
        session('2026-09-17', failed),
      ],
    });
    expect(result.exposures.map((exposure) => new Date(exposure.date).getDate())).toEqual([24, 17]);
    expect(result.consecutiveFailures).toBe(2);
    expect(result.action).toBe('hold');
  });

  it('infers the current load from the latest session when no target weight is set', () => {
    const result = suggest({
      target: { ...target, weight: null },
      exposures: [session('2026-09-20', top()), session('2026-09-24', top())],
    });
    expect(result.currentLoad).toBe(80);
    expect(result.suggestedLoad).toBe(82.5);
  });

  it('reports missing data', () => {
    expect(suggest({}).action).toBe('no_data');
    expect(suggest({}).explanation).toContain('Start at the target load of 80 kg');
    const empty = suggest({ target: { ...target, weight: null } });
    expect(empty.action).toBe('no_data');
    expect(empty.currentLoad).toBeNull();
  });
});

describe('getProgressionSuggestion: linear and manual', () => {
  const linear: ProgressionRule = { type: 'linear', increment: null, deload: null };
  const fiveByFive: ProgressionTarget = { sets: 5, minReps: 5, maxReps: 5, rir: null, weight: 100 };

  it('adds load after a single session with all sets at the rep target', () => {
    const result = suggest({
      rule: linear,
      target: fiveByFive,
      increment: 5,
      exposures: [
        session(
          '2026-09-24',
          Array.from({ length: 5 }, () => set(100, 5)),
        ),
      ],
    });
    expect(result.action).toBe('increase_load');
    expect(result.suggestedLoad).toBe(105);
  });

  it('uses the bottom of the range as the linear success criterion', () => {
    const result = suggest({
      rule: linear,
      target: { sets: 3, minReps: 5, maxReps: 8, rir: null, weight: 100 },
      exposures: [session('2026-09-24', [set(100, 5), set(100, 6), set(100, 5)])],
    });
    expect(result.action).toBe('increase_load');
  });

  it('never changes load under a manual rule', () => {
    const result = suggest({
      rule: { type: 'manual' },
      exposures: [session('2026-09-20', top()), session('2026-09-24', top())],
    });
    expect(result.action).toBe('manual');
    expect(result.suggestedLoad).toBe(80);
    expect(result.increment).toBeNull();
  });
});

describe('evaluateExposure and inferWorkingLoad', () => {
  it('ignores warm-up sets', () => {
    const evaluation = evaluateExposure(
      session('2026-09-24', [set(80, 8, 2, true), ...top()]),
      80,
      target,
      doubleRule,
    );
    expect(evaluation.setsAtLoad).toBe(3);
    expect(evaluation.outcome).toBe('success');
  });

  it('picks the most used load and prefers the heavier load on ties', () => {
    expect(inferWorkingLoad(session('2026-09-24', [set(80, 8), set(80, 8), set(85, 5)]))).toBe(80);
    expect(inferWorkingLoad(session('2026-09-24', [set(80, 8), set(85, 5)]))).toBe(85);
    expect(inferWorkingLoad(session('2026-09-24', [set(80, 8, null, true)]))).toBeNull();
  });
});

describe('describeProgressionRule', () => {
  it('describes each rule type', () => {
    expect(describeProgressionRule(doubleRule, '2.5 kg')).toContain('2 consecutive sessions');
    expect(
      describeProgressionRule({ type: 'linear', increment: null, deload: null }, '5 lb'),
    ).toContain('add 5 lb after every session');
    expect(describeProgressionRule({ type: 'manual' }, '')).toContain('Manual');
  });
});
