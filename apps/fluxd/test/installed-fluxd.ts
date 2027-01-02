import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeManifest } from '../src/release/make-manifest.ts';
import { madeRelease } from './made-release.ts';
import type { OnFinished } from './temp-folder.ts';
import { tempFolder } from './temp-folder.ts';

const source = fileURLToPath(new URL('../src/service/starter.sh', import.meta.url));

export interface Ran {
  readonly code: number | null;
  readonly out: string;
  readonly error: string;
}

export interface InstalledFluxd {
  // Everything is in here, and it is the home folder too. Its name has a space in it.
  readonly home: string;
  // The folder of the program.
  readonly program: string;
  readonly starter: string;
  // The folder of a stand-in for Node of this version. It says what it was given to run.
  readonly node: (name: string, version: string) => string;
  // Writes a file for all to run, and gives its path.
  readonly script: (path: string, text: string) => string;
  // Puts a version there whose program is this text, with all that a release has but its signature.
  readonly put: (version: string, text: string) => void;
  readonly inForce: (...lines: readonly string[]) => void;
  readonly read: (path: string) => string;
  // Runs the starter with no more than this environment and the home folder.
  readonly run: (env: Readonly<Record<string, string>>, ...args: readonly string[]) => Promise<Ran>;
  // The stand-in for launchctl, and what it was asked. In `launchd/` of the home folder, each line of the
  // file `refuses` has it refuse one start, and with `no-kill` it passes on no signal. With the folder
  // `systemd/runs` it is on Linux, and `systemd/program` is asked.
  readonly launchctl: string;
  readonly asked: () => string[];
}

// What launchctl does as far as fluxd asks for it, on a service that is there while the file `loaded` is.
export const standInLaunchctl = (folder: string): string => `#!/bin/sh
echo "$*" >> '${folder}/asked'
case $1 in
print) [ -f '${folder}/loaded' ] || exit 113; cat '${folder}/loaded' ;;
bootstrap) if [ -s '${folder}/refuses' ]; then
    sed -i.old 1d '${folder}/refuses'; echo 'Bootstrap failed: 125' >&2; exit 125
  fi
  printf 'x = {\\n\\tpath = %s\\n\\tstate = running\\n\\tpid = 77\\n\\tlast exit code = (never exited)\\n}\\n' "$3" > '${folder}/loaded' ;;
bootout) rm -f '${folder}/loaded' ;;
kill) [ ! -f '${folder}/no-kill' ] ;;
esac
`;

const script = (path: string, text: string): string => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, { mode: 0o755 });
  return path;
};
const read = (path: string): string => readFileSync(path, 'utf8');

// The starter, changed only in where it looks beside the PATH, so that it finds nothing of this machine
// and never the real launchctl or systemd.
export const changedStarter = (home: string, launchctl: string): string => {
  let text = read(source);
  for (const [path, instead] of [
    ['/bin/launchctl', `"${launchctl}"`],
    ['/run/systemd/system', `"${home}/systemd/runs"`],
    ['/run/user/', `"${home}/systemd/user/"`],
    ['/bin/systemctl', `"${home}/systemd/program"`],
    ['/opt/homebrew/bin', `"${home}/homebrew"`],
    ['/usr/local/bin', `"${home}/local"`],
  ] as const) {
    if (!text.includes(path)) throw new TypeError(`the starter does not name ${path}`);
    text = text.replaceAll(path, instead);
  }
  return text;
};

const runIn =
  (home: string, starter: string): InstalledFluxd['run'] =>
  async (env, ...args) => {
    const child = spawn(starter, args, { cwd: home, env: { HOME: home, ...env } });
    const said = { out: '', error: '' };
    child.stdout.setEncoding('utf8').on('data', (part: string) => {
      said.out += part;
    });
    child.stderr.setEncoding('utf8').on('data', (part: string) => {
      said.error += part;
    });
    child.stdin.end();
    await once(child, 'close');
    return { code: child.exitCode, ...said };
  };

// An installed fluxd in a temp folder: the starter, two versions and nothing else. `homeName`: of its home folder.
export const installedFluxd = async (
  onFinished?: OnFinished,
  homeName = 'a home',
): Promise<InstalledFluxd> => {
  const home = join(realpathSync.native(await tempFolder(onFinished)), homeName);
  const program = join(home, 'programs', 'fluxd');
  const starter = join(program, 'fluxd');
  const launchd = join(home, 'launchd');
  const launchctl = script(join(launchd, 'launchctl'), standInLaunchctl(launchd));
  script(starter, changedStarter(home, launchctl));
  const put = (version: string, text: string): void => {
    const files = new Map([...madeRelease.files, ['fluxd.mjs', madeRelease.bytesOf(text)]]);
    const folder = join(program, 'versions', version);
    mkdirSync(folder, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(join(folder, name), bytes);
    const manifest = makeManifest({ ...madeRelease.toMake, version, files });
    writeFileSync(join(folder, 'manifest.json'), manifest);
  };
  for (const version of ['3.0.0-rc.1', '3.0.0-rc.2']) put(version, '\n');
  const inForce = (...lines: readonly string[]): void => {
    writeFileSync(join(program, 'in-force'), lines.map((line) => `${line}\n`).join(''));
  };
  inForce('current 3.0.0-rc.2 24.11.0', 'before 3.0.0-rc.1 24.11.0', 'highest 3.0.0-rc.2');
  return {
    home,
    program,
    starter,
    script,
    put,
    inForce,
    read,
    launchctl,
    node: (name, version) => {
      const folder = join(home, name);
      const says = `#!/bin/sh\n[ "$1" = -p ] && echo "${version} $0" && exit\n`;
      script(join(folder, 'node'), `${says}echo "$0 ran: $*"\necho "PATH $PATH"\n`);
      return folder;
    },
    run: runIn(home, starter),
    asked: () => {
      try {
        return read(join(launchd, 'asked')).trim().split('\n');
      } catch {
        return [];
      }
    },
  };
};
