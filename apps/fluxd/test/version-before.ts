import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { makeManifest } from '../src/release/make-manifest.ts';
import { madeRelease } from './made-release.ts';
import { noLaunchctl } from './no-launchctl.ts';
import { onlyTemp } from './only-temp.ts';

export interface VersionBefore {
  readonly version: string;
  // The folder with its files, as they are published, but that they have no launchctl.
  readonly files: string;
}

type Contents = ReadonlyMap<string, Uint8Array>;

const put = (bundle: string, version: string, contents: Contents): VersionBefore => {
  const files = join(dirname(bundle), 'as a release');
  mkdirSync(files);
  for (const [name, bytes] of contents) writeFileSync(join(files, name), bytes);
  return { version, files };
};
const ownBuild = (bundle: string): VersionBefore => {
  const version = '3.0.0-rc.1';
  const files = new Map([...madeRelease.files, ['fluxd.mjs', readFileSync(bundle)]]);
  const manifest = makeManifest({ ...madeRelease.toMake, version, files });
  return put(bundle, version, new Map([...files, ['manifest.json', manifest]]));
};

// The text of the manifest as it is, but for the size and the sha256 of the files in `changed`.
const withThese = (manifest: string, changed: Contents): string =>
  manifest.replaceAll(/\{[^{}]*\}/gu, (entry) => {
    const bytes = changed.get((JSON.parse(entry) as { name: string }).name);
    if (bytes === undefined) return entry;
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    return entry
      .replace(/(?<="size"\s*:\s*)\d+/u, String(bytes.length))
      .replace(/(?<="sha256"\s*:\s*")[^"]*/u, sha256);
  });
const published = (bundle: string, files: string): VersionBefore => {
  const read = (name: string): Buffer => readFileSync(join(files, name));
  const manifest = String(read('manifest.json'));
  const { version } = JSON.parse(manifest) as VersionBefore;
  // Its licences are the only file that does not name it.
  const names = readdirSync(files).filter(
    (name) => !/^(?:manifest\.json|licences\.txt)/u.test(name),
  );
  const changed = new Map(
    names.map((name) => [
      name,
      madeRelease.bytesOf(onlyTemp.into(noLaunchctl.takenOutOf(String(read(name))))),
    ]),
  );
  const asIs: Contents = new Map([
    ['licences.txt', read('licences.txt')],
    ['manifest.json', madeRelease.bytesOf(withThese(manifest, changed))],
  ]);
  return put(bundle, version, new Map([...changed, ...asIs]));
};

// The one that a test goes back to. For a candidate, `FLUXD_BEFORE` is the folder with the files of the one
// before it. Without it, it is this build.
export const versionBefore = (bundle: string): VersionBefore => {
  const given = process.env['FLUXD_BEFORE'];
  return given === undefined ? ownBuild(bundle) : published(bundle, given);
};
