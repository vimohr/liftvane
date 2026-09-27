import { describe, expect, it } from 'vitest';
import { getRecentPerformanceTrend } from '@/training/trends';
import { session, set } from '../fixtures';

describe('getRecentPerformanceTrend', () => {
  it('detects an improving trend', () => {
    const trend = getRecentPerformanceTrend([
      session('2026-09-01', [set(80, 8)]),
      session('2026-09-08', [set(82.5, 8)]),
      session('2026-09-15', [set(85, 8)]),
      session('2026-09-22', [set(87.5, 8)]),
    ]);
    expect(trend.direction).toBe('improving');
    expect(trend.points).toHaveLength(4);
    expect(trend.changePercent).toBeCloseTo(9.4, 1);
    expect(trend.percentPerWeek).toBeGreaterThan(2);
  });

  it('detects a declining trend', () => {
    const trend = getRecentPerformanceTrend([
      session('2026-09-01', [set(100, 5)]),
      session('2026-09-08', [set(97.5, 5)]),
      session('2026-09-15', [set(95, 5)]),
    ]);
    expect(trend.direction).toBe('declining');
  });

  it('treats small changes as stable', () => {
    const trend = getRecentPerformanceTrend([
      session('2026-09-01', [set(100, 5)]),
      session('2026-09-08', [set(100, 5)]),
      session('2026-09-15', [set(100, 6)]),
      session('2026-09-22', [set(100, 5)]),
    ]);
    expect(trend.direction).toBe('stable');
  });

  it('requires a minimum number of sessions with load', () => {
    const trend = getRecentPerformanceTrend([
      session('2026-09-01', [set(100, 5)]),
      session('2026-09-08', [set(0, 10)]),
    ]);
    expect(trend.direction).toBe('insufficient_data');
    expect(trend.points).toHaveLength(1);
  });

  it('uses only the most recent sessions, oldest first', () => {
    const sessions = [1, 2, 3, 4, 5].map((week) =>
      session(`2026-08-0${week}`, [set(100 + week, 5)]),
    );
    const trend = getRecentPerformanceTrend(sessions, { maxSessions: 3 });
    expect(trend.points.map((point) => new Date(point.date).getDate())).toEqual([3, 4, 5]);
  });
});
