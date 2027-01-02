import { mkdirSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import { findRelease } from '../src/update/find-release.ts';
import type { ToPlace } from '../src/update/place-release.ts';
import type { InstalledFluxd, Ran } from './installed-fluxd.ts';
import { installedFluxd } from './installed-fluxd.ts';
import { madeRelease } from './made-release.ts';
import type { StandInReleases } from './stand-in-releases.ts';
import { standInReleases } from './stand-in-releases.ts';
import type { OnFinished } from './temp-folder.ts';

export interface UpdatableFluxd {
  readonly installed: InstalledFluxd;
  readonly github: StandInReleases;
  // The folder of the versions, and what is in it.
  readonly versions: string;
  readonly names: () => string[];
  readonly inForce: () => string;
  // Publishes a version whose program is this text, or one that says what `fluxd --version` says.
  readonly publish: (version: string, about?: { program?: string; node?: string }) => void;
  // Finds the newest one, and gives what is needed to put it in place.
  readonly order: (about?: Partial<ToPlace>) => Promise<ToPlace>;
  // Starts whatever is in force, as somebody does who types `fluxd --version`.
  readonly start: () => Promise<Ran>;
}

const saying = (version: string): string =>
  `console.log('fluxd ${version}, commit ${madeRelease.toMake.commit}');\n`;

// A Node that says it is another version, and is the one that runs this.
const nodeOf = (version: string): string =>
  `#!/bin/sh\n[ "$1" = -p ] && echo "${version} $0" && exit\nexec '${process.execPath}' "$@"\n`;

// An installed fluxd that runs rc.2 and has rc.1 from before, with a stand-in for GitHub to update from.
export const updatableFluxd = async (onFinished?: OnFinished): Promise<UpdatableFluxd> => {
  const [installed, github] = await Promise.all([
    installedFluxd(onFinished),
    standInReleases(onFinished),
  ]);
  const versions = join(installed.program, 'versions');
  for (const version of ['3.0.0-rc.1', '3.0.0-rc.2']) {
    installed.put(version, saying(version));
  }
  const bin = join(installed.home, 'bin');
  mkdirSync(bin);
  installed.script(join(bin, 'node'), nodeOf('24.11.0'));
  const env = { HOME: installed.home, PATH: bin };
  return {
    installed,
    github,
    versions: realpathSync.native(versions),
    names: () => readdirSync(versions).toSorted(),
    inForce: () => installed.read(join(installed.program, 'in-force')),
    publish: (version, { program = saying(version), node = '24.11.0' } = {}) => {
      const files = new Map([...madeRelease.files, ['fluxd.mjs', madeRelease.bytesOf(program)]]);
      github.publish(version, { files, node });
    },
    order: async (about = {}) => {
      const { signal } = new AbortController();
      const { source, keys } = github;
      const running = about.running ?? '3.0.0-rc.2';
      const found = await findRelease({ running, highest: undefined, signal, source, keys });
      if (!found.ok) throw new TypeError(found.why);
      const { release } = found;
      return { program: installed.program, release, running, env, signal, source, keys, ...about };
    },
    start: () => installed.run({ PATH: bin }, '--version'),
  };
};
