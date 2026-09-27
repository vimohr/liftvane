import { addDays, startOfWeek, type WeekStart } from './dates';
import { isWorkingSet } from './e1rm';
import type { SessionRecord } from './types';
import { roundTo } from './units';

export interface SessionVolume {
  /** Completed non-warm-up sets with at least one rep. */
  workingSets: number;
  totalReps: number;
  /** Volume load: sum of weight x reps over working sets. */
  tonnage: number;
}

export function calculateSessionVolume(session: SessionRecord): SessionVolume {
  let workingSets = 0;
  let totalReps = 0;
  let tonnage = 0;
  for (const set of session.sets) {
    if (!isWorkingSet(set)) continue;
    workingSets += 1;
    totalReps += set.reps;
    tonnage += Math.max(0, set.weight) * set.reps;
  }
  return { workingSets, totalReps, tonnage: roundTo(tonnage) };
}

export interface WeeklyVolume extends SessionVolume {
  /** Local midnight of the first day of the week. */
  weekStart: number;
  sessions: number;
}

export interface WeeklyVolumeOptions {
  /** Reference time; the last bucket is the week containing it. */
  now: number;
  weeks: number;
  weekStartsOn?: WeekStart;
}

/**
 * Volume per calendar week, oldest first, including empty weeks so charts keep a regular time axis.
 * Sessions outside the window are ignored.
 */
export function calculateWeeklyVolume(
  sessions: readonly SessionRecord[],
  { now, weeks, weekStartsOn = 1 }: WeeklyVolumeOptions,
): WeeklyVolume[] {
  const lastWeek = startOfWeek(now, weekStartsOn);
  const buckets: WeeklyVolume[] = [];
  const byStart = new Map<number, WeeklyVolume>();
  for (let index = weeks - 1; index >= 0; index -= 1) {
    const weekStart = startOfWeek(addDays(lastWeek, -7 * index), weekStartsOn);
    const bucket: WeeklyVolume = {
      weekStart,
      sessions: 0,
      workingSets: 0,
      totalReps: 0,
      tonnage: 0,
    };
    buckets.push(bucket);
    byStart.set(weekStart, bucket);
  }
  for (const session of sessions) {
    const bucket = byStart.get(startOfWeek(session.date, weekStartsOn));
    if (!bucket) continue;
    const volume = calculateSessionVolume(session);
    if (volume.workingSets === 0) continue;
    bucket.sessions += 1;
    bucket.workingSets += volume.workingSets;
    bucket.totalReps += volume.totalReps;
    bucket.tonnage = roundTo(bucket.tonnage + volume.tonnage);
  }
  return buckets;
}

export interface MuscleTaggedSession extends SessionRecord {
  primaryMuscles: readonly string[];
  secondaryMuscles: readonly string[];
}

/**
 * Working sets per muscle group. Each set counts fully toward primary muscles and with
 * `secondaryWeight` (default 0.5) toward secondary muscles, a common convention for weekly
 * hypertrophy volume.
 */
export function calculateMuscleSetVolume(
  sessions: readonly MuscleTaggedSession[],
  secondaryWeight = 0.5,
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const session of sessions) {
    const sets = session.sets.filter(isWorkingSet).length;
    if (sets === 0) continue;
    for (const muscle of session.primaryMuscles) {
      totals[muscle] = (totals[muscle] ?? 0) + sets;
    }
    for (const muscle of session.secondaryMuscles) {
      if (session.primaryMuscles.includes(muscle)) continue;
      totals[muscle] = roundTo((totals[muscle] ?? 0) + sets * secondaryWeight);
    }
  }
  return totals;
}
