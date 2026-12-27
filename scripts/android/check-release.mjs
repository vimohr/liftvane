import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, readReleaseConfig, validateUpgrade } from './common.mjs';

const config = readReleaseConfig();
if (process.argv[2] !== config.releaseTag)
  throw new Error(`The release tag must be ${config.releaseTag}, matching package.json.`);
const next = JSON.parse(
  readFileSync(resolve(ROOT, 'artifacts/android', config.releaseTag, 'update.json'), 'utf8'),
);
const headers = { Accept: 'application/vnd.github+json' };
if (process.env.GH_TOKEN) headers.Authorization = `Bearer ${process.env.GH_TOKEN}`;
const api = `https://api.github.com/repos/${config.repository}`;
const repository = await fetch(api, { headers, signal: AbortSignal.timeout(15000) });
if (!repository.ok)
  throw new Error(`Could not read the update repository (HTTP ${repository.status}).`);
if ((await repository.json()).private) {
  throw new Error(
    'Android update assets must be public. Configure a public release repository; never embed a GitHub token in the app.',
  );
}
const latest = await fetch(`${api}/releases/latest`, {
  headers,
  signal: AbortSignal.timeout(15000),
});
if (latest.status === 404) {
  console.log(
    'First published release: use the same key as any APK already installed on your phone.',
  );
} else {
  if (!latest.ok) throw new Error(`Could not verify the previous release (HTTP ${latest.status}).`);
  const previous = await latest.json();
  if (!previous.assets.some((asset) => asset.name === 'update.json')) {
    throw new Error(
      'The previous release has no update.json. Verify its signing identity before publishing a new release.',
    );
  }
  const manifestUrl = `https://github.com/${config.repository}/releases/download/${encodeURIComponent(previous.tag_name)}/update.json`;
  // The token is only used with api.github.com, never sent along an asset redirect.
  const manifest = await fetch(manifestUrl, { signal: AbortSignal.timeout(15000) });
  if (!manifest.ok)
    throw new Error(`Could not read the previous update manifest (HTTP ${manifest.status}).`);
  validateUpgrade(await manifest.json(), next);
  console.log('Verified: higher version code, original application ID, and original signing key.');
}
