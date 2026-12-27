import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const tool = `#!/usr/bin/env node
const fs = require('node:fs');
const name = require('node:path').basename(process.argv[1]);
const fixture = JSON.parse(process.env.LIFTVANE_TEST_FIXTURE);
const args = process.argv.slice(2);
const appId = 'io.github.vimohr.liftvane';
const old = args.at(-1).endsWith('installed.apk');
if (name === 'aapt') {
  console.log("package: name='" + appId + "' versionCode='" + (old ? fixture.oldCode : 3) + "' versionName='0.2.0'\\nsdkVersion:'24'");
} else if (name === 'apksigner') {
  console.log('Signer #1 certificate SHA-256 digest: ' + (old ? fixture.oldKey : 'a'.repeat(64)));
} else {
  fs.appendFileSync(process.env.LIFTVANE_TEST_LOG, JSON.stringify(args) + '\\n');
  const adb = args[0] === '-s' ? args.slice(2) : args;
  if (adb[0] === 'devices') console.log('List of devices attached\\nemulator-5554\\tdevice');
  else if (adb.includes('list')) console.log(fixture.installed ? 'package:' + appId : '');
  else if (adb.includes('path')) {
    if (!fixture.installed) process.exit(1);
    console.log('package:/data/app/liftvane/base.apk');
  } else if (adb[0] === 'pull') fs.writeFileSync(adb.at(-1), 'installed APK fixture');
  else if (adb[0] === 'install') console.log('Success');
  else throw new Error('Unexpected ADB operation: ' + adb.join(' '));
}
`;

function runInstaller(fixture, verify) {
  const directory = mkdtempSync(join(tmpdir(), 'liftvane-install-test-'));
  try {
    const sdk = join(directory, 'sdk');
    mkdirSync(join(sdk, 'build-tools/36.0.0'), { recursive: true });
    mkdirSync(join(sdk, 'platform-tools'), { recursive: true });
    mkdirSync(join(directory, 'tmp'));
    for (const name of ['aapt', 'apksigner', 'adb']) {
      const path = join(sdk, name === 'adb' ? 'platform-tools' : 'build-tools/36.0.0', name);
      writeFileSync(path, tool, { mode: 0o755 });
    }
    const apk = join(directory, 'new.apk');
    const log = join(directory, 'adb.jsonl');
    writeFileSync(apk, 'new APK fixture');
    const result = spawnSync(process.execPath, ['scripts/android/install-apk.mjs', apk], {
      encoding: 'utf8',
      env: {
        ...process.env,
        ANDROID_HOME: sdk,
        TMPDIR: join(directory, 'tmp'),
        LIFTVANE_TEST_FIXTURE: JSON.stringify({
          installed: true,
          oldCode: 2,
          oldKey: 'a'.repeat(64),
          ...fixture,
        }),
        LIFTVANE_TEST_LOG: log,
      },
    });
    const calls = existsSync(log)
      ? readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : [];
    const operations = calls.map((call) => (call[0] === '-s' ? call.slice(2) : call));
    assert.equal(
      operations.some((call) => call.includes('uninstall') || call.includes('clear')),
      false,
    );
    verify(result, operations);
  } finally {
    rmSync(directory, { recursive: true });
  }
}

test('a first installation does not require an existing APK or pm path to succeed', () => {
  runInstaller({ installed: false }, (result, calls) => {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      calls.some((call) => call.includes('path')),
      false,
    );
    assert.equal(calls.filter((call) => call[0] === 'install' && call[1] === '-r').length, 1);
  });
});

test('an existing app is updated in place only after checking its APK', () => {
  runInstaller({}, (result, calls) => {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      calls.some((call) => call[0] === 'pull'),
      true,
    );
    assert.equal(calls.filter((call) => call[0] === 'install' && call[1] === '-r').length, 1);
  });
});

test('a signing-key mismatch blocks installation while leaving the existing app installed', () => {
  runInstaller({ oldKey: 'b'.repeat(64) }, (result, calls) => {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /original signing key/);
    assert.equal(
      calls.some((call) => call[0] === 'install'),
      false,
    );
  });
});

test('an equal or lower build code is refused before installation', () => {
  for (const oldCode of [3, 4]) {
    runInstaller({ oldCode }, (result, calls) => {
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Increase.*versionCode/);
      assert.equal(
        calls.some((call) => call[0] === 'install'),
        false,
      );
    });
  }
});
