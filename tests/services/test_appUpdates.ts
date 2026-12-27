import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportBackup } from '@/db/backup';
import { createTestDatabase } from '../fixtures';

const native = vi.hoisted(() => ({ getInstalledApp: vi.fn(), openDownload: vi.fn() }));
const http = vi.hoisted(() => ({ get: vi.fn() }));
const backups = vi.hoisted(() => ({ savePreUpdateBackup: vi.fn() }));
vi.mock('@capacitor/core', () => ({ registerPlugin: () => native, CapacitorHttp: http }));
vi.mock('@/services/updateBackups', () => backups);

import {
  checkAndroidUpdate,
  downloadAndroidUpdate,
  evaluateAndroidRelease,
  getUpdateDownloadUrl,
  type AndroidRelease,
} from '@/services/appUpdates';

const installed = {
  applicationId: 'io.github.vimohr.liftvane',
  versionCode: 2,
  versionName: '0.1.0',
  signingCertificateSha256: 'a'.repeat(64),
  sdkVersion: 36,
};
const release: AndroidRelease = {
  formatVersion: 1,
  applicationId: installed.applicationId,
  versionCode: 3,
  versionName: '0.2.0',
  signingCertificateSha256: installed.signingCertificateSha256,
  minSdk: 24,
  apkSha256: 'b'.repeat(64),
  apkFileName: 'liftvane-0.2.0-3.apk',
  releaseTag: 'v0.2.0',
};

beforeEach(() => {
  vi.resetAllMocks();
  native.getInstalledApp.mockResolvedValue(installed);
  native.openDownload.mockResolvedValue(undefined);
  backups.savePreUpdateBackup.mockResolvedValue(undefined);
  http.get.mockResolvedValue({ status: 200, data: release });
});

describe('Android update checks', () => {
  it('uses the integer Android version code even if the old display version was 1.0', () => {
    expect(evaluateAndroidRelease(release, { ...installed, versionName: '1.0' }).status).toBe(
      'available',
    );
    expect(evaluateAndroidRelease(release, { ...installed, versionCode: 3 }).status).toBe(
      'current',
    );
    expect(evaluateAndroidRelease(release, { ...installed, versionCode: 4 }).status).toBe(
      'current',
    );
  });

  it('blocks a key change instead of suggesting an uninstall that would erase data', () => {
    const result = evaluateAndroidRelease(
      { ...release, signingCertificateSha256: 'c'.repeat(64) },
      installed,
    );
    expect(result.status).toBe('blocked');
    expect(result.message).toContain('Keep the app installed');
  });

  it('blocks the wrong application ID and unsupported Android versions', () => {
    expect(
      evaluateAndroidRelease({ ...release, applicationId: 'another.app' }, installed).status,
    ).toBe('blocked');
    expect(evaluateAndroidRelease({ ...release, minSdk: 37 }, installed).status).toBe('blocked');
  });

  it('rejects malformed metadata and download names, with no arbitrary URL accepted', () => {
    for (const value of [
      null,
      {},
      { ...release, versionCode: 2.5 },
      { ...release, apkFileName: '../another.apk' },
      { ...release, releaseTag: 'v9.0.0' },
      { ...release, apkFileName: 'liftvane-0.2.0-9.apk' },
      { ...release, apkUrl: 'https://untrusted.example/update.apk' },
    ]) {
      expect(() => evaluateAndroidRelease(value, installed)).toThrow();
    }
    expect(getUpdateDownloadUrl(release)).toBe(
      'https://github.com/vimohr/liftvane/releases/download/v0.2.0/liftvane-0.2.0-3.apk',
    );
  });

  it('reads GitHub release metadata through bounded native HTTP, accepting text or JSON', async () => {
    expect((await checkAndroidUpdate()).status).toBe('available');
    expect(http.get).toHaveBeenCalledWith(
      expect.objectContaining({ connectTimeout: 5000, readTimeout: 5000 }),
    );
    http.get.mockResolvedValue({ status: 200, data: JSON.stringify(release) });
    expect((await checkAndroidUpdate()).status).toBe('available');
  });

  it('treats an unpublished release as normal, and surfaces failed or invalid requests', async () => {
    http.get.mockResolvedValue({ status: 404 });
    expect((await checkAndroidUpdate()).status).toBe('unpublished');
    http.get.mockResolvedValue({ status: 503 });
    await expect(checkAndroidUpdate()).rejects.toThrow('could not be checked');
    http.get.mockResolvedValue({ status: 200, data: 'not JSON' });
    await expect(checkAndroidUpdate()).rejects.toThrow('invalid');
    http.get.mockRejectedValue(new Error('offline'));
    await expect(checkAndroidUpdate()).rejects.toThrow('offline');
  });
});

describe('update downloads', () => {
  it('verifies a backup before opening the APK and leaves all stored data untouched', async () => {
    const db = await createTestDatabase();
    await db.run(
      "INSERT INTO workouts (id, name, started_at, completed_at) VALUES ('logged', 'Upper A', 1, 2)",
    );
    const before = await exportBackup(db, { now: 10 });
    await downloadAndroidUpdate(db, release);
    expect(backups.savePreUpdateBackup).toHaveBeenCalledWith(db, 3);
    expect(backups.savePreUpdateBackup.mock.invocationCallOrder[0]).toBeLessThan(
      native.openDownload.mock.invocationCallOrder[0]!,
    );
    expect(native.openDownload).toHaveBeenCalledWith({ url: getUpdateDownloadUrl(release) });
    expect(await exportBackup(db, { now: 10 })).toEqual(before);
  });

  it('does not open a download if the saved backup fails', async () => {
    const db = await createTestDatabase();
    backups.savePreUpdateBackup.mockRejectedValue(new Error('storage full'));
    await expect(downloadAndroidUpdate(db, release)).rejects.toThrow('storage full');
    expect(native.openDownload).not.toHaveBeenCalled();
  });

  it('rechecks the installed signature at download time', async () => {
    const db = await createTestDatabase();
    native.getInstalledApp.mockResolvedValue({
      ...installed,
      signingCertificateSha256: 'd'.repeat(64),
    });
    await expect(downloadAndroidUpdate(db, release)).rejects.toThrow('different signing key');
    expect(backups.savePreUpdateBackup).not.toHaveBeenCalled();
    expect(native.openDownload).not.toHaveBeenCalled();
  });

  it('defers updates throughout an active workout, including one started while saving the backup', async () => {
    const db = await createTestDatabase();
    await db.run(
      "INSERT INTO workouts (id, name, started_at) VALUES ('active', 'Current workout', 1)",
    );
    await expect(downloadAndroidUpdate(db, release)).rejects.toThrow('Finish your current workout');
    expect(backups.savePreUpdateBackup).not.toHaveBeenCalled();
    await db.run("UPDATE workouts SET completed_at = 2 WHERE id = 'active'");
    backups.savePreUpdateBackup.mockImplementation(async () => {
      await db.run("INSERT INTO workouts (id, name, started_at) VALUES ('new', 'Next workout', 3)");
    });
    await expect(downloadAndroidUpdate(db, release)).rejects.toThrow('Finish your current workout');
    expect(native.openDownload).not.toHaveBeenCalled();
  });
});
