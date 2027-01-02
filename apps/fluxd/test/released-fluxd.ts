import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Rolldown } from 'tsdown';
import { onTestFinished } from 'vitest';

import type { FromElsewhere } from '../src/update/find-release.ts';
import { madeRelease } from './made-release.ts';
import { noLaunchctl } from './no-launchctl.ts';
import { onlyTemp } from './only-temp.ts';

const fluxd = fileURLToPath(new URL('..', import.meta.url));
const version = '0.0.0-any';

// What only a test puts in the place of these modules: another GitHub, other keys, and a version.
const instead = ({ source, keys }: FromElsewhere): Rolldown.Plugin => {
  const { commit } = madeRelease.toMake;
  const texts = {
    'release-source.ts': `export const releaseSource = ${JSON.stringify(source)};`,
    'trusted-keys.ts': `export const trustedKeys = ${JSON.stringify(keys)};`,
    'build-stamp.ts': `export const buildStamp = ${JSON.stringify({ version, commit })};`,
  };
  return {
    name: 'instead',
    load: (id) => Object.entries(texts).find(([name]) => id.endsWith(`/${name}`))?.[1],
  };
};

// The one file of a release, from the sources as they are now, that updates itself from a stand-in for
// GitHub, and has no launchctl. Gives its text for each version.
export const releasedFluxd = async (
  elsewhere: FromElsewhere,
  onFinished: (end: () => Promise<void>) => void = onTestFinished,
): Promise<(version: string) => string> => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'fluxd-test-')));
  onFinished(() => {
    rmSync(folder, { recursive: true, force: true });
    return Promise.resolve();
  });
  await build({ cwd: fluxd, outDir: folder, logLevel: 'silent', plugins: [instead(elsewhere)] });
  const text = onlyTemp.into(
    noLaunchctl.takenOutOf(readFileSync(join(folder, 'fluxd.mjs'), 'utf8')),
  );
  return (its) => text.replaceAll(version, its);
};
