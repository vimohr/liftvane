import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { exportBackup } from '@/db/backup';
import type { Database } from '@/db/database';
import { snapshotDatabase } from '@/db/snapshot';
import { shareTextFile } from './files';

async function saveVerifiedFile(path: string, contents: string): Promise<void> {
  await Filesystem.writeFile({
    path,
    data: contents,
    directory: Directory.Data,
    encoding: Encoding.UTF8,
    recursive: true,
  });
  const saved = await Filesystem.readFile({
    path,
    directory: Directory.Data,
    encoding: Encoding.UTF8,
  });
  if (saved.data !== contents) {
    throw new Error('The recovery backup could not be verified. Your existing data was kept.');
  }
}

/** Private app storage survives an in-place APK update; cache storage is unsuitable here. */
export async function savePreUpdateBackup(db: Database, versionCode: number): Promise<void> {
  const backup = await exportBackup(db);
  await saveVerifiedFile(
    `recovery/update-${versionCode}-${Date.now()}.json`,
    JSON.stringify(backup),
  );
}

/** A snapshot of the OLD schema remains available even if a future migration is faulty. */
export async function savePreMigrationSnapshot(db: Database, targetVersion: number): Promise<void> {
  const snapshot = await snapshotDatabase(db);
  await saveVerifiedFile(
    `recovery/schema-${snapshot.schemaVersion}-to-${targetVersion}-${Date.now()}.json`,
    JSON.stringify(snapshot),
  );
}

/** Works even when startup migrations failed and the normal Settings screen cannot open. */
export async function exportLatestRecoveryBackup(): Promise<void> {
  const directory = await Filesystem.readdir({ path: 'recovery', directory: Directory.Data });
  const latest = directory.files
    .filter((file) => /^(schema|update)-[A-Za-z0-9.-]+\.json$/.test(file.name))
    .sort((a, b) => b.mtime - a.mtime)[0];
  if (!latest)
    throw new Error(
      'There is no saved recovery backup on this device yet. Keep the app installed.',
    );
  const file = await Filesystem.readFile({
    path: `recovery/${latest.name}`,
    directory: Directory.Data,
    encoding: Encoding.UTF8,
  });
  if (typeof file.data !== 'string') throw new Error('The recovery backup could not be read.');
  await shareTextFile(`liftvane-recovery-${latest.name}`, file.data);
}

/** Explicit Delete all data must also remove the recovery copies introduced by updates. */
export async function clearRecoveryBackups(): Promise<void> {
  const root = await Filesystem.readdir({ path: '', directory: Directory.Data });
  if (!root.files.some((file) => file.name === 'recovery')) return;
  await Filesystem.rmdir({ path: 'recovery', directory: Directory.Data, recursive: true });
}
