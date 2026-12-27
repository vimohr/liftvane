import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const APPLICATION_ID = 'io.github.vimohr.liftvane';

export function readReleaseConfig() {
  const config = JSON.parse(readFileSync(resolve(ROOT, 'android/release.json'), 'utf8'));
  const { version } = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
  if (
    !Number.isSafeInteger(config.versionCode) ||
    config.versionCode < 1 ||
    config.versionCode > 2_100_000_000
  ) {
    throw new Error('android/release.json needs a positive integer versionCode.');
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(config.repository)) {
    throw new Error('android/release.json needs a GitHub owner/repository.');
  }
  if (!/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(version)) {
    throw new Error('package.json needs a semantic version without build metadata.');
  }
  return { ...config, versionName: version, releaseTag: `v${version}` };
}

export function androidSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    resolve(homedir(), 'Library/Android/sdk'),
    '/opt/homebrew/share/android-commandlinetools',
  ];
  const sdk = candidates.find((path) => path && existsSync(resolve(path, 'build-tools')));
  if (!sdk) throw new Error('Set ANDROID_HOME to an Android SDK with build-tools installed.');
  return sdk;
}

export function androidTool(name) {
  const sdk = androidSdk();
  if (name === 'adb') return resolve(sdk, 'platform-tools/adb');
  const versions = readdirSync(resolve(sdk, 'build-tools')).sort((a, b) =>
    b.localeCompare(a, undefined, { numeric: true }),
  );
  const tool = versions
    .map((version) => resolve(sdk, 'build-tools', version, name))
    .find((path) => existsSync(path));
  if (!tool) throw new Error(`Android build-tools do not contain ${name}.`);
  return tool;
}

export function fingerprint(value) {
  const normalized = String(value ?? '')
    .replaceAll(':', '')
    .trim()
    .toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalized))
    throw new Error('A SHA-256 signing certificate fingerprint is required.');
  return normalized;
}

export function parseApkInfo(badging, certificates) {
  const packageLine = badging.split('\n').find((line) => line.startsWith('package:')) ?? '';
  const field = (name) => new RegExp(`${name}='([^']*)'`).exec(packageLine)?.[1];
  const signers = [
    ...certificates.matchAll(/Signer #\d+ certificate SHA-256 digest: ([a-fA-F0-9:]+)/g),
  ];
  if (signers.length !== 1)
    throw new Error('The APK must have exactly one verified signing certificate.');
  const info = {
    applicationId: field('name'),
    versionCode: Number(field('versionCode')),
    versionName: field('versionName'),
    minSdk: Number(/^sdkVersion:'(\d+)'/m.exec(badging)?.[1]),
    signingCertificateSha256: fingerprint(signers[0][1]),
    debuggable: /^application-debuggable/m.test(badging),
  };
  if (
    !info.applicationId ||
    !info.versionName ||
    !Number.isSafeInteger(info.versionCode) ||
    info.versionCode < 1 ||
    !Number.isSafeInteger(info.minSdk) ||
    info.minSdk < 1
  ) {
    throw new Error('The APK version or minimum SDK could not be read.');
  }
  return info;
}

export function inspectApk(path) {
  const badging = execFileSync(androidTool('aapt'), ['dump', 'badging', resolve(path)], {
    encoding: 'utf8',
  });
  const certificates = execFileSync(
    androidTool('apksigner'),
    ['verify', '--print-certs', resolve(path)],
    { encoding: 'utf8' },
  );
  return parseApkInfo(badging, certificates);
}

export function validateReleaseApk(info, config, expectedFingerprint) {
  if (info.applicationId !== APPLICATION_ID)
    throw new Error(
      'The APK application ID changed. App data would belong to a different installation.',
    );
  if (info.versionName !== config.versionName || info.versionCode !== config.versionCode) {
    throw new Error('The APK version does not match package.json and android/release.json.');
  }
  if (info.debuggable) throw new Error('Debug APKs must not be published as production releases.');
  if (info.signingCertificateSha256 !== fingerprint(expectedFingerprint)) {
    throw new Error(
      'The APK signing key differs from LIFTVANE_SIGNING_CERT_SHA256. Keep the original signing key.',
    );
  }
}

export function validateUpgrade(previous, next) {
  if (previous.applicationId !== next.applicationId)
    throw new Error('An update must keep the same application ID.');
  if (previous.signingCertificateSha256 !== next.signingCertificateSha256) {
    throw new Error(
      'An update must keep the original signing key. Do not uninstall the existing app.',
    );
  }
  if (next.versionCode <= previous.versionCode)
    throw new Error('Increase android/release.json versionCode for every update.');
}
