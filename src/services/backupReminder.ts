import { exportBackup, parseBackup, restoreBackup } from '@/db/backup';
import type { Database } from '@/db/database';
import type { SqlExecutor } from '@/db/driver';
import { getMetaValue, setMetaValue } from '@/db/repositories/settings';
import { getActiveWorkoutId, hasWorkoutCompletedAfter } from '@/db/repositories/workouts';
import { calendarDaysBetween } from '@/training';
import { shareTextFile } from './files';

const BACKED_UP_KEY = 'backup_created_at';
const REMINDED_KEY = 'backup_reminded_at';

async function getTime(exec: SqlExecutor, key: string): Promise<number | null> {
  const value = await getMetaValue(exec, key);
  return value === null ? null : Number(value);
}

export const getLastBackupAt = (exec: SqlExecutor): Promise<number | null> =>
  getTime(exec, BACKED_UP_KEY);

/** Restarts the reminder interval, whether or not the user made a backup. */
export const recordReminder = (exec: SqlExecutor, now = Date.now()): Promise<void> =>
  setMetaValue(exec, REMINDED_KEY, String(now), now);

/** Hands a backup file to the user. Resolves with false if they closed the share sheet. */
export async function saveBackup(db: Database, now = Date.now()): Promise<boolean> {
  const backup = await exportBackup(db, { now });
  const saved = await shareTextFile(
    `liftvane-backup-${backup.exportedAt.slice(0, 10)}.json`,
    JSON.stringify(backup, null, 2),
  );
  if (saved) await setMetaValue(db, BACKED_UP_KEY, String(now), now);
  return saved;
}

/** Replaces all data with the backup, which then counts as the latest backup of that data. */
export async function restoreSavedBackup(
  db: Database,
  raw: unknown,
  now = Date.now(),
): Promise<void> {
  const exportedAt = Date.parse(parseBackup(raw).exportedAt);
  await restoreBackup(db, raw);
  await setMetaValue(db, BACKED_UP_KEY, String(Number.isNaN(exportedAt) ? now : exportedAt), now);
  await recordReminder(db, now);
}

/**
 * Whether to ask for a backup now: `intervalDays` calendar days after the last backup or reminder,
 * outside a workout, and only if a workout was finished since the last backup. The first call
 * starts the interval, so new users are not asked on their first day.
 */
export async function isBackupReminderDue(
  db: Database,
  intervalDays: number,
  now = Date.now(),
): Promise<boolean> {
  if (intervalDays === 0) return false;
  const backedUpAt = await getTime(db, BACKED_UP_KEY);
  const remindedAt = await getTime(db, REMINDED_KEY);
  if (backedUpAt === null && remindedAt === null) {
    await recordReminder(db, now);
    return false;
  }
  const since = Math.max(backedUpAt ?? 0, remindedAt ?? 0);
  if (calendarDaysBetween(since, now) < intervalDays) return false;
  if ((await getActiveWorkoutId(db)) !== null) return false;
  return hasWorkoutCompletedAfter(db, backedUpAt ?? 0);
}
