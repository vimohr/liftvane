import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import {
  fingerprint,
  parseApkInfo,
  validateReleaseApk,
  validateUpgrade,
} from '../../../scripts/android/common.mjs';

const info = {
  applicationId: 'io.github.vimohr.liftvane',
  versionCode: 3,
  versionName: '0.2.0',
  minSdk: 24,
  signingCertificateSha256: 'a'.repeat(64),
  debuggable: false,
};

test('reads the actual APK identity and certificate; rejects unsigned and multi-signed APKs', () => {
  const badging =
    "package: name='io.github.vimohr.liftvane' versionCode='3' versionName='0.2.0'\nsdkVersion:'24'\n";
  const signer = `Signer #1 certificate SHA-256 digest: ${'a'.repeat(64)}\n`;
  assert.deepEqual(parseApkInfo(badging, signer), info);
  assert.throws(() => parseApkInfo(badging, ''), /exactly one/);
  assert.throws(() => parseApkInfo(badging, signer + signer.replace('#1', '#2')), /exactly one/);
});

test('release packaging refuses changed keys, changed identities, wrong versions and debug builds', () => {
  validateReleaseApk(info, info, info.signingCertificateSha256);
  assert.throws(() => validateReleaseApk(info, info, 'b'.repeat(64)), /signing key differs/);
  assert.throws(
    () => validateReleaseApk({ ...info, applicationId: 'different.app' }, info, 'a'.repeat(64)),
    /application ID changed/,
  );
  assert.throws(
    () => validateReleaseApk({ ...info, versionCode: 2 }, info, 'a'.repeat(64)),
    /version does not match/,
  );
  assert.throws(
    () => validateReleaseApk({ ...info, debuggable: true }, info, 'a'.repeat(64)),
    /Debug APKs/,
  );
  assert.throws(() => validateReleaseApk(info, info, undefined), /fingerprint is required/);
});

test('upgrades require a strictly higher build code and the original identity', () => {
  const previous = { ...info, versionCode: 2 };
  validateUpgrade(previous, info);
  assert.throws(() => validateUpgrade(info, info), /Increase/);
  assert.throws(() => validateUpgrade(info, previous), /Increase/);
  assert.throws(
    () => validateUpgrade(previous, { ...info, signingCertificateSha256: 'b'.repeat(64) }),
    /original signing key/,
  );
  assert.throws(
    () => validateUpgrade(previous, { ...info, applicationId: 'other.app' }),
    /same application ID/,
  );
});

test('certificate pins accept conventional colon-separated fingerprints', () => {
  assert.equal(fingerprint(Array(32).fill('AB').join(':')), 'ab'.repeat(32));
  assert.throws(() => fingerprint('not a digest'));
});

test('the build entrypoint provides help without invoking a build', () => {
  const help = execFileSync('bash', ['scripts/android/build-apk.sh', '--help'], {
    encoding: 'utf8',
  });
  assert.match(help, /debug\|release/);
});
