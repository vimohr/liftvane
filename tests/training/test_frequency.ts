import { describe, expect, it } from 'vitest';
import { calculateDaysSinceLastExposure, calculateExerciseFrequency } from '@/training/frequency';
import { localTime, session, set } from '../fixtures';

describe('calculateExerciseFrequency', () => {
  it('counts sessions with working sets inside the window', () => {
    const sessions = [
      session('2026-08-20', [set(80, 8)]), // outside a 28-day window
      session('2026-09-01', [set(80, 8)]),
      session('2026-09-08', [set(80, 8)]),
      session('2026-09-15', [set(40, 10, null, true)]), // warm-up only
      session('2026-09-22', [set(80, 8)]),
    ];
    const frequency = calculateExerciseFrequency(sessions, {
      now: localTime('2026-09-24'),
      windowDays: 28,
    });
    expect(frequency.sessions).toBe(3);
    expect(frequency.perWeek).toBe(0.75);
  });
});

describe('calculateDaysSinceLastExposure', () => {
  it('counts local calendar days', () => {
    const sessions = [session('2026-09-20', [set(80, 8)]), session('2026-09-10', [set(80, 8)])];
    expect(calculateDaysSinceLastExposure(sessions, localTime('2026-09-24', 8))).toBe(4);
    expect(calculateDaysSinceLastExposure(sessions, localTime('2026-09-20', 23))).toBe(0);
  });

  it('returns null without working sets', () => {
    expect(calculateDaysSinceLastExposure([], Date.now())).toBeNull();
  });
});
