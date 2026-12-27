import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  APPLICATION_ID,
  ROOT,
  inspectApk,
  readReleaseConfig,
  validateReleaseApk,
  validateUpgrade,
} from './common.mjs';

const apk = process.argv[2];
if (!apk)
  throw new Error('Usage: node scripts/android/package-release.mjs path/to/app-release.apk');
const config = readReleaseConfig();
const info = inspectApk(apk);
validateReleaseApk(info, config, process.env.LIFTVANE_SIGNING_CERT_SHA256);
if (process.env.LIFTVANE_PREVIOUS_MANIFEST) {
  validateUpgrade(JSON.parse(readFileSync(process.env.LIFTVANE_PREVIOUS_MANIFEST, 'utf8')), info);
}
const directory = resolve(ROOT, 'artifacts/android', config.releaseTag);
mkdirSync(directory, { recursive: true });
const apkFileName = `liftvane-${config.versionName}-${config.versionCode}.apk`;
copyFileSync(apk, resolve(directory, apkFileName));
const manifest = {
  formatVersion: 1,
  applicationId: APPLICATION_ID,
  versionCode: info.versionCode,
  versionName: info.versionName,
  minSdk: info.minSdk,
  signingCertificateSha256: info.signingCertificateSha256,
  apkSha256: createHash('sha256').update(readFileSync(apk)).digest('hex'),
  apkFileName,
  releaseTag: config.releaseTag,
};
writeFileSync(resolve(directory, 'update.json'), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(resolve(directory, 'SHA256SUMS'), `${manifest.apkSha256}  ${apkFileName}\n`);
console.log(`Release files: ${directory}`);
console.log('Publish the APK and update.json together. Keep the signing key backed up.');
