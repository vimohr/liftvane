import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportBackup } from '@/db/backup';
import { createTestDatabase } from '../fixtures';

const filesystem = vi.hoisted(() => ({
  writeFile: vi.fn(),
  readFile: vi.fn(),
  readdir: vi.fn(),
  rmdir: vi.fn(),
}));
const files = vi.hoisted(() => ({ shareTextFile: vi.fn() }));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: filesystem,
}));
vi.mock('@/services/files', () => files);
import {
  exportLatestRecoveryBackup,
  clearRecoveryBackups,
  savePreMigrationSnapshot,
  savePreUpdateBackup,
} from '@/services/updateBackups';

let saved: Map<string, string>;
beforeEach(() => {
  vi.resetAllMocks();
  saved = new Map();
  filesystem.writeFile.mockImplementation(
    async ({ path, data }: { path: string; data: string }) => {
      saved.set(path, data);
      return { uri: path };
    },
  );
  filesystem.readFile.mockImplementation(async ({ path }: { path: string }) => ({
    data: saved.get(path),
  }));
});

async function loggedDatabase() {
  const db = await createTestDatabase();
  const [exercise] = await db.query<{ id: string }>('SELECT id FROM exercises LIMIT 1');
  await db.run(
    "INSERT INTO workouts (id, name, started_at, completed_at) VALUES ('w', 'My logged workout', 1, 2)",
  );
  await db.run(
    "INSERT INTO workout_exercises (id, workout_id, exercise_id, sort_order) VALUES ('we', 'w', ?, 0)",
    [exercise!.id],
  );
  await db.run(
    "INSERT INTO sets (id, workout_exercise_id, set_number, weight, reps, completed_at) VALUES ('s', 'we', 1, 80, 5, 2)",
  );
  return db;
}

describe('durable update backups', () => {
  it('removes recovery copies only for an explicit data deletion, handling apps with no backups yet', async () => {
    filesystem.readdir.mockResolvedValueOnce({ files: [] });
    await clearRecoveryBackups();
    expect(filesystem.rmdir).not.toHaveBeenCalled();
    filesystem.readdir.mockResolvedValueOnce({ files: [{ name: 'recovery' }] });
    await clearRecoveryBackups();
    expect(filesystem.rmdir).toHaveBeenCalledWith({
      path: 'recovery',
      directory: 'DATA',
      recursive: true,
    });
    filesystem.readdir.mockResolvedValueOnce({ files: [{ name: 'recovery' }] });
    filesystem.rmdir.mockRejectedValueOnce(new Error('could not remove recovery copies'));
    await expect(clearRecoveryBackups()).rejects.toThrow('could not remove recovery copies');
  });
  it('saves and reads back a complete restorable backup in private data storage, including logged sets', async () => {
    const db = await loggedDatabase();
    const before = await exportBackup(db, { now: 5 });
    await savePreUpdateBackup(db, 3);
    const [path, text] = [...saved.entries()][0]!;
    expect(path).toMatch(/^recovery\/update-3-\d+\.json$/);
    expect(filesystem.writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ directory: 'DATA', recursive: true }),
    );
    const backup = JSON.parse(text);
    expect(backup.tables.sets).toEqual(before.tables.sets);
    expect(backup.tables.workouts).toEqual(before.tables.workouts);
    expect(backup).not.toHaveProperty('apiKey');
    expect(await exportBackup(db, { now: 5 })).toEqual(before);
  });

  it('aborts on a write error or corrupt readback rather than pretending a backup exists', async () => {
    const db = await loggedDatabase();
    filesystem.writeFile.mockRejectedValueOnce(new Error('disk full'));
    await expect(savePreUpdateBackup(db, 3)).rejects.toThrow('disk full');
    filesystem.readFile.mockResolvedValueOnce({ data: 'truncated' });
    await expect(savePreUpdateBackup(db, 3)).rejects.toThrow('could not be verified');
  });

  it('captures the old schema and rows without assuming the new schema exists', async () => {
    const db = await loggedDatabase();
    await savePreMigrationSnapshot(db, 2);
    const snapshot = JSON.parse([...saved.values()][0]!);
    expect(snapshot.schemaVersion).toBe(1);
    expect(snapshot.schema.some((entry: { name: string }) => entry.name === 'sets')).toBe(true);
    expect(snapshot.tables.sets[0]).toMatchObject({ weight: 80, reps: 5 });
  });

  it('allows a saved recovery file to be shared even when the database cannot open', async () => {
    saved.set('recovery/schema-1-to-2-99.json', '{"recovery":"workouts"}');
    filesystem.readdir.mockResolvedValue({
      files: [
        { name: 'update-2-1.json', mtime: 1 },
        { name: 'schema-1-to-2-99.json', mtime: 99 },
        { name: 'unrelated.txt', mtime: 100 },
      ],
    });
    await exportLatestRecoveryBackup();
    expect(files.shareTextFile).toHaveBeenCalledWith(
      'liftvane-recovery-schema-1-to-2-99.json',
      '{"recovery":"workouts"}',
    );
  });
});
