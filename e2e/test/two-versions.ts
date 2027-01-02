import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { noLaunchctl } from '../../apps/fluxd/test/no-launchctl.ts';
import { onlyTemp } from '../../apps/fluxd/test/only-temp.ts';
import { versionBefore } from '../../apps/fluxd/test/version-before.ts';
import { built } from '../built.ts';
import { madeManifest } from './made-manifest.ts';
import type { MadeUpBox } from './made-up-box.ts';

const lowest = '24.11.0';
const later = '3.99.0';

export interface TwoVersions {
  readonly before: string;
  // Whether that is a published one.
  readonly isPublished: boolean;
  readonly later: string;
  readonly starter: string;
  // The later one is in force from now on, with the other to go back to.
  readonly putInForce: () => Promise<void>;
}

const isPublished = process.env['FLUXD_BEFORE'] !== undefined;

const withoutLaunchctl = async (file: string): Promise<string> =>
  noLaunchctl.takenOutOf(await readFile(file, 'utf8'));

// The starter of the version before, as an update never replaces it, and a Node where it looks first.
const putStarter = async (starter: string, files: string, programs: string): Promise<void> => {
  const text = isPublished
    ? await readFile(join(files, 'starter.sh'), 'utf8')
    : await withoutLaunchctl(built('fluxd').replace(/fluxd\.mjs$/u, 'starter.sh'));
  await writeFile(starter, text, { mode: 0o755 });
  const node = `#!/bin/sh\nexec '${process.execPath}' "$@"\n`;
  await writeFile(join(programs, 'node'), node, { mode: 0o755 });
};

// An installed fluxd in the folder of this box, without launchctl: the version before, which is in force at
// first, and the build of this checkout as a later one. The one before is the published one if
// `FLUXD_BEFORE` is the folder with its files, and else this build too.
export const twoVersions = async ({ folder }: MadeUpBox): Promise<TwoVersions> => {
  const [build, installed] = [join(folder, 'build'), join(folder, 'installed')];
  await mkdir(build);
  const bundle = join(build, 'fluxd.mjs');
  await writeFile(bundle, onlyTemp.into(await withoutLaunchctl(built('fluxd'))));
  const { version, files } = versionBefore(bundle);

  const its = join(installed, 'versions', later);
  await cp(files, join(installed, 'versions', version), { recursive: true });
  await cp(files, its, { recursive: true });
  await cp(bundle, join(its, 'fluxd.mjs'));
  // It is made of all files in the folder, and is none of them.
  await rm(join(its, 'manifest.json'));
  await writeFile(join(its, 'manifest.json'), madeManifest(its, later).manifest);
  const starter = join(installed, 'fluxd');
  await putStarter(starter, files, join(folder, 'programs'));

  const inForce = (...lines: readonly string[]): Promise<void> =>
    writeFile(join(installed, 'in-force'), lines.map((line) => `${line}\n`).join(''));
  const older = `${version} ${lowest}`;
  await inForce(`current ${older}`);
  return {
    before: version,
    isPublished,
    later,
    starter,
    putInForce: () => inForce(`current ${later} ${lowest}`, `before ${older}`, `highest ${later}`),
  };
};
