import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { aboutService } from './about-service.ts';

// The log of a runner is public. So no link to pair with, no digits to compare, and nothing that is as
// long as a key.
const cleaned = (text: string): string =>
  text
    .replaceAll(/https?:\/\/\S+#\S*/gu, '(a link)')
    // Without its address.
    .replaceAll(/[\w-]{43}\.[\w-]{22}/gu, '(a link)')
    .replaceAll(/[\w+/=-]{32,}/gu, (long) =>
      /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u.test(long) ? long : '(something long)',
    )
    // The app has them a second time, one by one, for a screen reader.
    .replaceAll(/\b(?:\d{3}\s?\d{3}|\d(?: \d){5})\b/gu, '(digits)');

const textOf = (error: unknown): string =>
  error instanceof Error ? (error.stack ?? '') : String(error);

const last = (file: string): string =>
  existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(-60).join('\n') : 'not there';

// launchd has it write there.
const saidByV2 = (folder: string): string => last(join(folder, 'home/.flux/flux-daemon.log'));

const processes = (folder: string): string => {
  const args = ['-A', '-ww', '-o', 'pid=,ppid=,pgid=,stat=,lstart=,command='];
  const { stdout } = spawnSync('/bin/ps', args, { encoding: 'utf8' });
  return stdout
    .split('\n')
    .filter((line) => line.includes(folder) || /setInterval|setTimeout/u.test(line))
    .map((line) => line.slice(0, 400))
    .join('\n');
};

const all = (folder: string): string =>
  Object.entries({
    'launchd on V2': aboutService.printed('v2') || 'not known',
    'launchd on V3': aboutService.printed('v3') || 'not known',
    'processes (number, parent, group, state, start, command)': processes(folder),
    'the last that V2 said': saidByV2(folder),
    'the last that V3 said': last(join(folder, 'data/fluxd-output.txt')),
  })
    .map(([title, text]) => `--- ${title}\n${text}`)
    .join('\n');

interface Telling {
  readonly tell?: (folder: string) => string;
  readonly print?: (text: string) => void;
}

// Nobody can look at that machine afterwards. So if this fails, or takes longer than it may, all that is
// needed to find out why is said before anything is cleared up. What is told, and where, are others in the
// test of this alone.
const orTell = async (
  folder: string,
  longest: number,
  act: () => Promise<void>,
  { tell = all, print = console.log }: Telling = {},
): Promise<void> => {
  const over = new AbortController();
  const late = async (): Promise<never> => {
    await delay(longest, undefined, { signal: over.signal });
    throw new TypeError(`it was not through after ${String(longest / 1000)} seconds`);
  };
  try {
    await Promise.race([act(), late()]);
  } catch (error) {
    try {
      print(cleaned(tell(folder)));
    } catch (another) {
      // What went wrong first says more.
      print(cleaned(`the rest cannot be told: ${textOf(another)}`));
    }
    // oxlint-disable-next-line preserve-caught-error -- it would be printed as it was
    throw new TypeError(cleaned(textOf(error)));
  } finally {
    over.abort();
  }
};

export const tellWhy = { cleaned, saidByV2, orTell };
