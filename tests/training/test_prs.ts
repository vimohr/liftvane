import { describe, expect, it } from 'vitest';
import {
  annotateSessionPRs,
  computePersonalRecords,
  detectEstimated1RMPR,
  detectRepPR,
  detectSessionVolumePR,
  detectSetPRs,
  detectWeightPR,
} from '@/training/prs';
import { session, set } from '../fixtures';

const history = [set(100, 5), set(100, 4), set(90, 8), set(60, 10, null, true)];

describe('detectWeightPR', () => {
  it('requires a heavier load than every earlier working set', () => {
    expect(detectWeightPR(history, set(102.5, 1))).toBe(true);
    expect(detectWeightPR(history, set(100, 6))).toBe(false);
  });

  it('ignores warm-up history and needs prior data', () => {
    expect(detectWeightPR([set(200, 1, null, true)], set(150, 1))).toBe(false);
    expect(detectWeightPR([], set(150, 1))).toBe(false);
  });
});

describe('detectRepPR', () => {
  it('flags sets that no earlier set matched in both load and reps', () => {
    expect(detectRepPR(history, set(100, 6))).toBe(true);
    expect(detectRepPR(history, set(90, 9))).toBe(true);
    expect(detectRepPR(history, set(95, 6))).toBe(true);
  });

  it('does not flag sets dominated by earlier sets', () => {
    expect(detectRepPR(history, set(100, 5))).toBe(false);
    expect(detectRepPR(history, set(90, 5))).toBe(false);
  });

  it('works for bodyweight exercises', () => {
    expect(detectRepPR([set(0, 10)], set(0, 11))).toBe(true);
    expect(detectRepPR([set(0, 10)], set(0, 10))).toBe(false);
  });
});

describe('detectEstimated1RMPR', () => {
  it('compares against the best earlier e1RM', () => {
    // Best earlier: 90 x 8 -> 114.0; 100 x 5 -> 116.67
    expect(detectEstimated1RMPR(history, set(100, 6))).toBe(true); // 120
    expect(detectEstimated1RMPR(history, set(95, 6))).toBe(false); // 114
  });
});

describe('detectSetPRs', () => {
  it('reports a weight PR instead of the implied rep PR', () => {
    expect(detectSetPRs(history, set(105, 1))).toEqual(['weight']);
    expect(detectSetPRs(history, set(105, 4))).toEqual(['weight', 'e1rm']);
    expect(detectSetPRs(history, set(100, 6))).toEqual(['reps', 'e1rm']);
    expect(detectSetPRs(history, set(80, 5))).toEqual([]);
  });
});

describe('annotateSessionPRs', () => {
  it('judges each set against history and earlier sets of the same session', () => {
    const prior = [session('2026-09-01', [set(80, 8), set(80, 8), set(80, 7)])];
    const today = session('2026-09-04', [
      set(60, 8, null, true),
      set(82.5, 8),
      set(82.5, 8),
      set(82.5, 6),
    ]);
    expect(annotateSessionPRs(prior, today)).toEqual([[], ['weight', 'e1rm'], [], []]);
  });

  it('does not flag PRs on the first ever session', () => {
    const first = session('2026-09-01', [set(80, 8), set(85, 5)]);
    expect(annotateSessionPRs([], first)).toEqual([[], []]);
  });
});

describe('computePersonalRecords', () => {
  const sessions = [
    session('2026-08-01', [set(100, 5), set(100, 5)], 'a'),
    session('2026-08-08', [set(105, 3), set(90, 10)], 'b'),
    session('2026-08-15', [set(105, 3), set(50, 20, null, true)], 'c'),
  ];

  it('finds heaviest weight, best e1RM, most reps and best session volume', () => {
    const records = computePersonalRecords(sessions);
    expect(records.heaviestWeight).toMatchObject({ value: 105, workoutId: 'b' });
    expect(records.bestE1RM).toMatchObject({ value: 120, weight: 90, reps: 10, workoutId: 'b' });
    expect(records.mostReps).toMatchObject({ value: 10, workoutId: 'b' });
    expect(records.bestSessionVolume).toMatchObject({ value: 1215, workoutId: 'b' });
  });

  it('builds a rep-max table from the heaviest load for each rep count', () => {
    const { repMaxes } = computePersonalRecords(sessions, 'epley', 10);
    expect(repMaxes.map((entry) => [entry.reps, entry.weight])).toEqual([
      [1, 105],
      [2, 105],
      [3, 105],
      [4, 100],
      [5, 100],
      [6, 90],
      [7, 90],
      [8, 90],
      [9, 90],
      [10, 90],
    ]);
  });

  it('keeps the earliest performance on ties', () => {
    expect(computePersonalRecords(sessions).heaviestWeight?.workoutId).toBe('b');
  });

  it('returns empty records without data', () => {
    expect(computePersonalRecords([])).toEqual({
      heaviestWeight: null,
      bestE1RM: null,
      mostReps: null,
      bestSessionVolume: null,
      repMaxes: [],
    });
  });
});

describe('detectSessionVolumePR', () => {
  it('compares tonnage against earlier sessions', () => {
    const prior = [session('2026-09-01', [set(80, 8), set(80, 8)])];
    expect(detectSessionVolumePR(prior, session('2026-09-04', [set(80, 8), set(80, 9)]))).toBe(
      true,
    );
    expect(detectSessionVolumePR(prior, session('2026-09-04', [set(80, 8), set(80, 8)]))).toBe(
      false,
    );
    expect(detectSessionVolumePR([], session('2026-09-04', [set(80, 8)]))).toBe(false);
  });
});
