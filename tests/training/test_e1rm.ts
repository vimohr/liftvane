import { describe, expect, it } from 'vitest';
import { bestSetByE1RM, calculateEstimated1RM, sessionBestE1RM } from '@/training/e1rm';
import { session, set } from '../fixtures';

describe('calculateEstimated1RM', () => {
  it('applies the Epley formula', () => {
    expect(calculateEstimated1RM(100, 5)).toBeCloseTo(116.667, 3);
    expect(calculateEstimated1RM(80, 8)).toBeCloseTo(101.333, 3);
  });

  it('returns the lifted weight for a single rep', () => {
    expect(calculateEstimated1RM(140, 1)).toBe(140);
    expect(calculateEstimated1RM(140, 1, 'brzycki')).toBe(140);
  });

  it('applies the Brzycki formula', () => {
    expect(calculateEstimated1RM(100, 5, 'brzycki')).toBeCloseTo(112.5, 6);
  });

  it('falls back to Epley where Brzycki is undefined', () => {
    expect(calculateEstimated1RM(20, 40, 'brzycki')).toBeCloseTo(calculateEstimated1RM(20, 40), 6);
  });

  it('returns 0 for sets without load or reps', () => {
    expect(calculateEstimated1RM(0, 10)).toBe(0);
    expect(calculateEstimated1RM(100, 0)).toBe(0);
    expect(calculateEstimated1RM(-5, 5)).toBe(0);
  });
});

describe('bestSetByE1RM', () => {
  it('ignores warm-up sets', () => {
    const best = bestSetByE1RM([set(120, 3, null, true), set(100, 5), set(90, 8)]);
    expect(best?.set.weight).toBe(100);
    expect(best?.e1rm).toBeCloseTo(116.667, 3);
  });

  it('returns null when no set has load', () => {
    expect(bestSetByE1RM([set(0, 12), set(0, 10)])).toBeNull();
    expect(sessionBestE1RM(session('2026-09-01', []))).toBeNull();
  });
});
