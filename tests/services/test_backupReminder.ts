import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportBackup, wipeAllData } from '@/db/backup';
import type { Database } from '@/db/database';
import {
  addWorkoutExercise,
  completeSet,
  finishWorkout,
  getWorkoutDetail,
  startEmptyWorkout,
} from '@/db/repositories/workouts';
import {
  getLastBackupAt,
  isBackupReminderDue,
  recordReminder,
  restoreSavedBackup,
  saveBackup,
} from '@/services/backupReminder';
import { addDays } from '@/training';
import { createTestDatabase, T0 } from '../fixtures';

const share = vi.hoisted(() => vi.fn());
vi.mock('@/services/files', () => ({ shareTextFile: share }));

const day = (days: number, hours = 0) => addDays(T0, days) + hours * 3_600_000;

async function startWorkout(db: Database, start: number): Promise<string> {
  const id = await startEmptyWorkout(db, 'Workout', start);
  await addWorkoutExercise(db, id, 'bench-press');
  const [exercise] = (await getWorkoutDetail(db, id)).exercises;
  await completeSet(db, exercise!.sets[0]!.id, { weight: 80, reps: 5, rir: 2 }, start + 1000);
  return id;
}

async function logWorkout(db: Database, start: number): Promise<void> {
  await finishWorkout(db, await startWorkout(db, start), { now: start + 2000 });
}

let db: Database;

beforeEach(async () => {
  share.mockReset().mockResolvedValue(true);
  db = await createTestDatabase();
});

describe('isBackupReminderDue', () => {
  it('starts the interval on the first launch, also with older workouts', async () => {
    await logWorkout(db, day(-30));
    expect(await isBackupReminderDue(db, 7, day(0))).toBe(false);
    expect(await isBackupReminderDue(db, 7, day(6))).toBe(false);
    expect(await isBackupReminderDue(db, 7, day(7))).toBe(true);
  });

  it('counts calendar days, so a slightly earlier session on the same weekday still asks', async () => {
    await isBackupReminderDue(db, 7, day(0));
    await logWorkout(db, day(1));
    expect(await isBackupReminderDue(db, 7, day(7, -3))).toBe(true);
  });

  it('waits another interval after a reminder or a backup', async () => {
    await isBackupReminderDue(db, 7, day(0));
    await logWorkout(db, day(1));
    await recordReminder(db, day(7));
    expect(await isBackupReminderDue(db, 7, day(13))).toBe(false);
    expect(await isBackupReminderDue(db, 7, day(14))).toBe(true);
    await saveBackup(db, day(14));
    await logWorkout(db, day(15));
    expect(await isBackupReminderDue(db, 7, day(20))).toBe(false);
    expect(await isBackupReminderDue(db, 7, day(21))).toBe(true);
  });

  it('follows the chosen interval and can be turned off', async () => {
    await isBackupReminderDue(db, 7, day(0));
    await logWorkout(db, day(1));
    expect(await isBackupReminderDue(db, 1, day(1, 1))).toBe(true);
    expect(await isBackupReminderDue(db, 30, day(29))).toBe(false);
    expect(await isBackupReminderDue(db, 0, day(365))).toBe(false);
  });

  it('does not ask without new workouts or during one', async () => {
    await logWorkout(db, day(0));
    await saveBackup(db, day(1));
    expect(await isBackupReminderDue(db, 7, day(60))).toBe(false);
    const active = await startWorkout(db, day(61));
    expect(await isBackupReminderDue(db, 7, day(61))).toBe(false);
    await finishWorkout(db, active, { now: day(61, 1) });
    expect(await isBackupReminderDue(db, 7, day(61, 2))).toBe(true);
  });
});

describe('saveBackup', () => {
  it('records the time of the backup', async () => {
    expect(await getLastBackupAt(db)).toBeNull();
    expect(await saveBackup(db, T0)).toBe(true);
    expect(await getLastBackupAt(db)).toBe(T0);
    expect(share).toHaveBeenCalledWith(
      expect.stringMatching(/^liftvane-backup-\d{4}-\d{2}-\d{2}\.json$/),
      expect.stringContaining('"format": "liftvane-backup"'),
    );
  });

  it('does not count a closed share sheet or a failure as a backup', async () => {
    share.mockResolvedValue(false);
    expect(await saveBackup(db, T0)).toBe(false);
    share.mockRejectedValue(new Error('disk full'));
    await expect(saveBackup(db, T0)).rejects.toThrow('disk full');
    expect(await getLastBackupAt(db)).toBeNull();
  });
});

describe('restoreSavedBackup', () => {
  it('treats the restored file as the latest backup', async () => {
    await isBackupReminderDue(db, 7, day(0));
    await logWorkout(db, day(1));
    const backup: unknown = JSON.parse(JSON.stringify(await exportBackup(db, { now: day(2) })));
    await wipeAllData(db);
    await restoreSavedBackup(db, backup, day(40));
    expect(await getLastBackupAt(db)).toBe(day(2));
    expect(await isBackupReminderDue(db, 7, day(40))).toBe(false);
  });
});
