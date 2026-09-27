import { calendarDaysBetween, DAY_MS } from './dates';
import { isWorkingSet } from './e1rm';
import type { SessionRecord } from './types';
import { roundTo } from './units';

export interface ExerciseFrequency {
  /** Sessions with at least one working set inside the window. */
  sessions: number;
  windowDays: number;
  perWeek: number;
}

export function calculateExerciseFrequency(
  sessions: readonly SessionRecord[],
  { now, windowDays }: { now: number; windowDays: number },
): ExerciseFrequency {
  const since = now - windowDays * DAY_MS;
  const count = sessions.filter(
    (session) => session.date > since && session.date <= now && session.sets.some(isWorkingSet),
  ).length;
  return { sessions: count, windowDays, perWeek: roundTo((count / windowDays) * 7, 2) };
}

/** Calendar days since the most recent session with a working set, or null if there is none. */
export function calculateDaysSinceLastExposure(
  sessions: readonly SessionRecord[],
  now: number,
): number | null {
  let latest: number | null = null;
  for (const session of sessions) {
    if (!session.sets.some(isWorkingSet)) continue;
    if (latest === null || session.date > latest) latest = session.date;
  }
  return latest === null ? null : calendarDaysBetween(latest, now);
}
