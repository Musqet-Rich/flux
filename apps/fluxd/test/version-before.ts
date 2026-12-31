import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { makeManifest } from '../src/release/make-manifest.ts';
import { madeRelease } from './made-release.ts';

export interface VersionBefore {
  readonly version: string;
  // The folder with its files, as they are published.
  readonly files: string;
}

const ownBuild = (bundle: string): VersionBefore => {
  const [version, files] = ['3.0.0-rc.1', join(dirname(bundle), 'as a release')];
  const contents = new Map([...madeRelease.files, ['fluxd.mjs', readFileSync(bundle)]]);
  mkdirSync(files);
  for (const [name, bytes] of contents) writeFileSync(join(files, name), bytes);
  const manifest = makeManifest({ ...madeRelease.toMake, version, files: contents });
  writeFileSync(join(files, 'manifest.json'), manifest);
  return { version, files };
};
const published = (files: string): VersionBefore => {
  const { version } = JSON.parse(
    readFileSync(join(files, 'manifest.json'), 'utf8'),
  ) as VersionBefore;
  return { version, files };
};

// The one that a test goes back to. For a candidate, `FLUXD_BEFORE` is the folder with the files of the one
// before it. Without it, it is this build.
export const versionBefore = (bundle: string): VersionBefore => {
  const given = process.env['FLUXD_BEFORE'];
  return given === undefined ? ownBuild(bundle) : published(given);
};
