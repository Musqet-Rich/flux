import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { installScript } from '../../../scripts/install-script.ts';
import { placesIn, type Places } from '../src/install/places-in.ts';
import { changedStarter, standInLaunchctl } from './installed-fluxd.ts';
import { type Ended, installStarter, type Started, type Typed } from './start-installer.ts';
import { madeRelease } from './made-release.ts';
import { type StandInReleases, standInReleases } from './stand-in-releases.ts';
import { someTools } from './some-tools.ts';
import { type OnFinished, tempFolder } from './temp-folder.ts';

export const version = '3.0.0-rc.1';

export interface InstallWorld {
  readonly home: string;
  readonly places: Places;
  readonly data: string;
  readonly github: StandInReleases;
  readonly starter: string;
  // Types the line: the script comes by a pipe, as from curl.
  readonly type: (how?: Typed) => Promise<Ended>;
  readonly start: (how?: Typed) => Started;
  // The whole of it.
  readonly script: (version?: string, installer?: string) => Buffer;
  // Runs the installer alone, in a temp folder that stays.
  readonly direct: (how?: Typed) => Promise<Ended>;
  // Publishes this version with this program, or with one that only notes what it is asked to do, and with
  // the starter of this world or another one.
  readonly publish: (version?: string, program?: string, by?: string) => void;
  // From now on that program does nothing that it is asked to do.
  readonly refuse: () => void;
  // What that program was asked to do.
  readonly asked: () => string[];
  // The folder for temp files, and what is left in it.
  readonly temp: string;
  readonly left: () => string[];
  // All in the home folder but what the tests put there.
  readonly made: () => string[];
  readonly path: string;
  readonly launchctl: string;
}

// Ends with 7 where the file `refuses` is, else does as it is told.
const noting = (one: string, log: string): string => `
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
const args = process.argv.slice(2).join(' ');
if (args === '--version') console.log('fluxd ${one}, commit x');
else {
  appendFileSync(${JSON.stringify(log)}, args + ' stdin:' + readFileSync(0, 'utf8').length + '\\n');
  if (existsSync(${JSON.stringify(`${log}.refuses`)})) { console.error('fluxd: made up'); process.exitCode = 7; }
}
`;

// A home folder with nothing in it, a PATH with a Node and little else, and a stand-in for launchctl.
const madeUpComputer = async (onFinished: OnFinished | undefined) => {
  const top = realpathSync.native(await tempFolder(onFinished));
  const at = (name: string): string => join(top, name);
  const [home, temp, path, launchctl] = [at('a home'), at('temp'), at('bin'), at('launchctl')];
  mkdirSync(home, { mode: 0o700 });
  mkdirSync(temp);
  someTools(path);
  writeFileSync(join(path, 'node'), `#!/bin/sh\nexec '${process.execPath}' "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(launchctl, standInLaunchctl(top), { mode: 0o755 });
  return { top, home, temp, path, launchctl, log: at('told') };
};

// A made-up home folder in which fluxd is to be installed, with a stand-in for GitHub. `installer` is the
// bundled `install-entry.ts`. Nothing of this machine is found there but some tools. It lasts for one test, or for
// as long as `onFinished` has it.
export const installWorld = async (
  installer: string,
  onFinished?: OnFinished,
): Promise<InstallWorld> => {
  const here = await madeUpComputer(onFinished);
  const { home, temp, path, launchctl, log } = here;
  const starter = changedStarter(here.top, launchctl);
  const github = await standInReleases(onFinished);
  const places = placesIn(home);
  const start = installStarter({ ...here, version, github, path: `${path}:${places.bin}` });
  const world: InstallWorld = {
    home,
    temp,
    places,
    data: join(home, '.fluxd'),
    github,
    starter,
    path,
    launchctl,
    script: (one = version, by = installer) =>
      Buffer.from(installScript({ version: one, node: '24.11.0', starter, installer: by })),
    type: (how) => world.start(how).ended,
    start: ({ shell = '/bin/sh', args = [], bytes, after = '', ...how } = {}) => {
      const script = world.script(how.version, how.installer).subarray(0, bytes);
      const input = Buffer.concat([script, Buffer.from(after)]);
      return start(shell, ['-s', '--', ...args], input, how);
    },
    direct: ({ args = [], ...how } = {}) => {
      const folder = mkdtempSync(join(temp, 'direct-'));
      writeFileSync(join(folder, 'install.mjs'), installer);
      return start(process.execPath, [join(folder, 'install.mjs'), ...args], '', how).ended;
    },
    publish: (one = version, program = noting(one, log), by = starter) => {
      const files = new Map([
        ...madeRelease.files,
        ['fluxd.mjs', madeRelease.bytesOf(program)] as const,
        ['starter.sh', madeRelease.bytesOf(by)] as const,
      ]);
      github.publish(one, { files });
    },
    refuse: () => {
      writeFileSync(`${log}.refuses`, '');
    },
    asked: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []),
    left: () => readdirSync(temp),
    made: () => readdirSync(home, { recursive: true, encoding: 'utf8' }).toSorted(),
  };
  world.publish();
  return world;
};
