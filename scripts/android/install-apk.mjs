import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { APPLICATION_ID, androidTool, inspectApk, validateUpgrade } from './common.mjs';

const apk = process.argv[2];
if (!apk || process.argv.length > 4)
  throw new Error('Usage: npm run android:install -- path/to/app.apk [device-serial]');
const next = inspectApk(apk);
if (next.applicationId !== APPLICATION_ID) throw new Error('This is not a Liftvane APK.');
const adb = androidTool('adb');
let serial = process.argv[3];
if (!serial) {
  const devices = execFileSync(adb, ['devices'], { encoding: 'utf8' })
    .split('\n')
    .map((line) => /^(\S+)\s+device$/.exec(line)?.[1])
    .filter(Boolean);
  if (devices.length !== 1)
    throw new Error('Connect exactly one device, or pass its serial number.');
  [serial] = devices;
}
const runAdb = (args) => execFileSync(adb, ['-s', serial, ...args], { encoding: 'utf8' });
const packages = runAdb(['shell', 'pm', 'list', 'packages', APPLICATION_ID]).trim().split('\n');
if (packages.includes(`package:${APPLICATION_ID}`)) {
  const paths = runAdb(['shell', 'pm', 'path', APPLICATION_ID]).trim().split('\n');
  const base = paths.find((path) => path.endsWith('/base.apk')) ?? paths[0];
  if (!base?.startsWith('package:'))
    throw new Error('The installed APK could not be found. Keep the existing app installed.');
  const directory = mkdtempSync(resolve(tmpdir(), 'liftvane-installed-apk-'));
  const previousApk = resolve(directory, 'installed.apk');
  runAdb(['pull', base.replace(/^package:/, '').trim(), previousApk]);
  validateUpgrade(inspectApk(previousApk), next);
}
// There is deliberately no uninstall fallback: a failed update must keep the existing data.
const installed = spawnSync(adb, ['-s', serial, 'install', '-r', resolve(apk)], {
  stdio: 'inherit',
});
if (installed.error) throw installed.error;
process.exitCode = installed.status ?? 1;
