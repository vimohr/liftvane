import { CapacitorHttp, registerPlugin } from '@capacitor/core';
import { z } from 'zod';
import releaseConfig from '../../android/release.json';
import type { Database } from '@/db/database';
import { getActiveWorkoutId } from '@/db/repositories/workouts';
import { savePreUpdateBackup } from './updateBackups';

export const UPDATE_REPOSITORY = releaseConfig.repository;
export const UPDATE_MANIFEST_URL = `https://github.com/${UPDATE_REPOSITORY}/releases/latest/download/update.json`;

const releaseSchema = z
  .object({
    formatVersion: z.literal(1),
    applicationId: z.string().min(1),
    versionCode: z.number().int().positive().max(2_100_000_000),
    versionName: z.string().regex(/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/),
    minSdk: z.number().int().positive(),
    signingCertificateSha256: z.string().regex(/^[a-f0-9]{64}$/),
    apkSha256: z.string().regex(/^[a-f0-9]{64}$/),
    apkFileName: z.string().regex(/^liftvane-[A-Za-z0-9.-]+\.apk$/),
    releaseTag: z.string().regex(/^v\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/),
  })
  .strict();

export type AndroidRelease = z.infer<typeof releaseSchema>;

export interface InstalledAndroidApp {
  applicationId: string;
  versionCode: number;
  versionName: string;
  signingCertificateSha256: string;
  sdkVersion: number;
}

interface AndroidUpdatesPlugin {
  getInstalledApp(): Promise<InstalledAndroidApp>;
  openDownload(options: { url: string }): Promise<void>;
}

const AndroidUpdates = registerPlugin<AndroidUpdatesPlugin>('AndroidUpdates');

export interface UpdateCheck {
  installed: InstalledAndroidApp;
  release: AndroidRelease | null;
  status: 'available' | 'current' | 'unpublished' | 'blocked';
  message: string | null;
}

export function evaluateAndroidRelease(raw: unknown, installed: InstalledAndroidApp): UpdateCheck {
  const parsed = releaseSchema.safeParse(raw);
  if (!parsed.success)
    throw new Error('The published update information is invalid. Try again later.');
  const release = parsed.data;
  if (
    release.releaseTag !== `v${release.versionName}` ||
    release.apkFileName !== `liftvane-${release.versionName}-${release.versionCode}.apk`
  ) {
    throw new Error('The published update files do not match their version. Try again later.');
  }
  if (release.applicationId !== installed.applicationId) {
    return {
      installed,
      release,
      status: 'blocked',
      message: 'This release belongs to a different app. Keep your current installation.',
    };
  }
  if (release.versionCode <= installed.versionCode) {
    return { installed, release: null, status: 'current', message: null };
  }
  if (release.signingCertificateSha256 !== installed.signingCertificateSha256) {
    return {
      installed,
      release,
      status: 'blocked',
      message:
        'This release uses a different signing key and cannot update this installation. Keep the app installed to preserve your workouts; ask for an APK signed with the original key.',
    };
  }
  if (release.minSdk > installed.sdkVersion) {
    return {
      installed,
      release,
      status: 'blocked',
      message: 'This release needs a newer Android version. Your installed app can still be used.',
    };
  }
  return { installed, release, status: 'available', message: null };
}

export async function checkAndroidUpdate(): Promise<UpdateCheck> {
  const installed = await AndroidUpdates.getInstalledApp();
  // Native HTTP avoids browser CORS restrictions on GitHub's release-asset redirect.
  const response = await CapacitorHttp.get({
    url: UPDATE_MANIFEST_URL,
    connectTimeout: 5000,
    readTimeout: 5000,
    responseType: 'text',
    headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
  });
  if (response.status === 404) {
    return { installed, release: null, status: 'unpublished', message: null };
  }
  if (response.status !== 200) throw new Error('Updates could not be checked. Try again later.');
  let raw: unknown = response.data;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      throw new Error('The published update information is invalid. Try again later.');
    }
  }
  return evaluateAndroidRelease(raw, installed);
}

export function getUpdateDownloadUrl(release: AndroidRelease): string {
  return `https://github.com/${UPDATE_REPOSITORY}/releases/download/${encodeURIComponent(release.releaseTag)}/${encodeURIComponent(release.apkFileName)}`;
}

/** No installer is opened unless the key matches, no workout is active, and a backup is verified. */
export async function downloadAndroidUpdate(db: Database, release: AndroidRelease): Promise<void> {
  const checked = evaluateAndroidRelease(release, await AndroidUpdates.getInstalledApp());
  if (checked.status !== 'available') {
    throw new Error(checked.message ?? 'This update is no longer newer than the installed app.');
  }
  if (await getActiveWorkoutId(db)) throw new Error('Finish your current workout before updating.');
  await savePreUpdateBackup(db, release.versionCode);
  if (await getActiveWorkoutId(db)) throw new Error('Finish your current workout before updating.');
  await AndroidUpdates.openDownload({ url: getUpdateDownloadUrl(release) });
}
