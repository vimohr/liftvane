import { DAY_MS } from './dates';
import { sessionBestE1RM } from './e1rm';
import type { E1rmFormula, SessionRecord } from './types';
import { roundTo } from './units';

export type TrendDirection = 'improving' | 'stable' | 'declining' | 'insufficient_data';

export interface TrendPoint {
  date: number;
  e1rm: number;
}

export interface PerformanceTrend {
  direction: TrendDirection;
  /** Least-squares slope of the best e1RM per session, as a percentage of the mean per week. */
  percentPerWeek: number | null;
  /** Change from the first to the last session in the window, in percent. */
  changePercent: number | null;
  points: TrendPoint[];
}

export interface TrendOptions {
  formula?: E1rmFormula;
  /** Most recent sessions to include. */
  maxSessions?: number;
  minSessions?: number;
  /** |percentPerWeek| below this threshold counts as stable. */
  stableThreshold?: number;
}

/**
 * Direction of recent strength performance from the best e1RM of each session, using a
 * least-squares fit over time so irregular session spacing is handled correctly.
 */
export function getRecentPerformanceTrend(
  sessions: readonly SessionRecord[],
  { formula = 'epley', maxSessions = 8, minSessions = 3, stableThreshold = 0.5 }: TrendOptions = {},
): PerformanceTrend {
  const points: TrendPoint[] = [];
  for (const session of [...sessions].sort((a, b) => b.date - a.date)) {
    const e1rm = sessionBestE1RM(session, formula);
    if (e1rm !== null) points.push({ date: session.date, e1rm: roundTo(e1rm) });
    if (points.length >= maxSessions) break;
  }
  points.reverse();

  if (points.length < minSessions) {
    return { direction: 'insufficient_data', percentPerWeek: null, changePercent: null, points };
  }

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const xs = points.map((point) => (point.date - first.date) / (7 * DAY_MS));
  const ys = points.map((point) => point.e1rm);
  const meanX = xs.reduce((sum, x) => sum + x, 0) / xs.length;
  const meanY = ys.reduce((sum, y) => sum + y, 0) / ys.length;
  let covariance = 0;
  let variance = 0;
  for (let index = 0; index < xs.length; index += 1) {
    covariance += (xs[index]! - meanX) * (ys[index]! - meanY);
    variance += (xs[index]! - meanX) ** 2;
  }
  const changePercent = roundTo(((last.e1rm - first.e1rm) / first.e1rm) * 100, 1);
  if (variance === 0 || meanY === 0) {
    return { direction: 'insufficient_data', percentPerWeek: null, changePercent, points };
  }
  const percentPerWeek = roundTo((covariance / variance / meanY) * 100, 2);
  const direction: TrendDirection =
    percentPerWeek > stableThreshold
      ? 'improving'
      : percentPerWeek < -stableThreshold
        ? 'declining'
        : 'stable';
  return { direction, percentPerWeek, changePercent, points };
}
