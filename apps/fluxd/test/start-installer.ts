import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';

import type { SystemdPrograms } from '../src/service/systemd-programs.ts';
import type { ReleaseSource } from '../src/update/release-source.ts';
import type { Ran } from './installed-fluxd.ts';
import type { StandInReleases } from './stand-in-releases.ts';

export interface Typed {
  readonly args?: readonly string[];
  readonly shell?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly platform?: NodeJS.Platform;
  readonly uid?: number;
  // Stand-ins for what systemd is asked with. Without them there is no systemd.
  readonly systemd?: SystemdPrograms;
  readonly version?: string;
  // Another one than the installer of that home folder.
  readonly installer?: string;
  readonly source?: ReleaseSource;
  readonly keys?: readonly string[];
  // For `install-entry.ts`.
  readonly killAt?: number;
  readonly fullFrom?: number;
  readonly isCounted?: boolean;
  readonly isSpoilt?: boolean;
  readonly isReading?: boolean;
  readonly isWithoutPs?: boolean;
  // How much of the script arrives.
  readonly bytes?: number;
  // What comes after it in the same pipe.
  readonly after?: string;
}

export interface Ended extends Ran {
  readonly signal: string | null;
}

export interface Started {
  readonly child: ChildProcess;
  readonly ended: Promise<Ended>;
}

export interface InstallerHere {
  readonly top: string;
  readonly home: string;
  readonly temp: string;
  readonly launchctl: string;
  readonly version: string;
  readonly github: StandInReleases;
  readonly path: string;
}

// Starts a script or the installer in it with no more than what is given here.
export const installStarter =
  ({ top, home, temp, launchctl, version, github, path }: InstallerHere) =>
  (program: string, args: readonly string[], input: string | Buffer, how: Typed): Started => {
    const { source = github.source, keys = github.keys, platform = 'linux' } = how;
    const { killAt, fullFrom, isCounted, isSpoilt, isReading, isWithoutPs, uid, systemd } = how;
    const about = { version: how.version ?? version, source, keys, platform, launchctl };
    const given = JSON.stringify({
      ...about,
      killAt,
      fullFrom,
      isCounted,
      isSpoilt,
      isReading,
      isWithoutPs,
      uid,
      systemd,
    });
    const child = spawn(program, args, {
      cwd: top,
      env: {
        HOME: home,
        PATH: path,
        TMPDIR: temp,
        INSTALL_TEST: given,
        ...how.env,
      },
      // A group of its own, as a terminal gives it.
      detached: true,
    });
    const said = { out: '', error: '' };
    child.stdout.setEncoding('utf8').on('data', (part: string) => {
      said.out += part;
    });
    child.stderr.setEncoding('utf8').on('data', (part: string) => {
      said.error += part;
    });
    // It may end before it has read all.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
    const ended = once(child, 'close').then(() => ({
      code: child.exitCode,
      signal: child.signalCode,
      ...said,
    }));
    return { child, ended };
  };
