import type { ChildProcessByStdio } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Readable, Writable } from 'node:stream';
import { delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onTestFinished } from 'vitest';

import { noAgents } from './fake-program.ts';

const pathOf = (file: string): string => fileURLToPath(new URL(file, import.meta.url));
// What Node is given to run the sources as they are, but that they have no launchctl. The entry is the last.
export const sources = ['--import', pathOf('without-launchctl.ts'), pathOf('../src/index.ts')];

export interface Running {
  child: ChildProcessByStdio<Writable, Readable, Readable>;
  // Everything it wrote until this is in it.
  until: (text: string) => Promise<string>;
  ended: Promise<{ code: number | null; signal: string | null; out: string; error: string }>;
  // All that it has said so far of what is wrong. That there is no agent is left out, as there
  // never is one that starts. `ended` also leaves out that the relay is away, as it nearly always is here.
  errors: () => string;
  // The same with nothing left out.
  allErrors: () => string;
}

// Gives a line of a shell a real terminal, for its output and for the keyboard: what comes here is
// what is typed. A Mac's `script` takes no socket, which is what Node gives, so there it gets a
// pipe. Not on Linux: its bash waits for the `cat`, which waits for the end of what is typed.
const atTerminal = (line: string): [string, string[]] =>
  process.platform === 'darwin'
    ? ['bash', ['-c', 'script -q /dev/null sh -c "$1" < <(cat 2> /dev/null)', 'bash', line]]
    : ['script', ['-qec', line, '/dev/null']];

const notStarting =
  /^fluxd: (?:Claude Code|Pi) was found on this box, but it does not start\..*\n/gmu;

const watched = (
  home: string,
  folder: string,
  command: string,
  args: readonly string[],
  {
    relay = 'http://127.0.0.1:9',
    first = noAgents,
  }: Partial<Record<'relay' | 'first', string>> = {},
): Running => {
  const child = spawn(command, args, {
    env: {
      ...process.env,
      PATH: [first, noAgents, process.env['PATH'] ?? ''].join(delimiter),
      HOME: home,
      FLUXD_DATA: folder,
      FLUXD_RELAY: relay,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  let out = '';
  let error = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    out += text;
  });
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    error += text;
  });
  const until = async (text: string): Promise<string> => {
    if (out.includes(text)) return out;
    await once(child.stdout, 'data');
    return until(text);
  };
  const errors = (): string => error.replaceAll(notStarting, '');
  const ended = (async () => {
    await once(child, 'close');
    return {
      code: child.exitCode,
      signal: child.signalCode,
      out,
      error: errors().replace(/^fluxd: the relay cannot be reached\..*\n/mu, ''),
    };
  })();
  return { child, until, ended, errors, allErrors: () => error };
};

export interface FluxdAt {
  // On this data folder and with a relay on this machine that is not there. Killed after the test if it
  // still runs.
  run: (home: string, folder: string, ...args: readonly string[]) => Running;
  // The same, typed as a line of a shell at a real terminal, in which `fluxd` stands for the program.
  // What is written to it comes from the keyboard.
  typed: (home: string, folder: string, line: string) => Running;
}

interface FluxdBy extends FluxdAt {
  // The same as `run`, without a command and at a relay that is there.
  atRelay: (home: string, folder: string, relay: string) => Running;
}

// fluxd as a program, which Node runs with these arguments.
const fluxdBy = (program: readonly string[]): FluxdBy => ({
  run: (home, folder, ...args) => watched(home, folder, process.execPath, [...program, ...args]),
  atRelay: (home, folder, relay) => watched(home, folder, process.execPath, program, { relay }),
  typed: (home, folder, line) =>
    watched(
      home,
      folder,
      ...atTerminal(
        line.replaceAll('fluxd', [process.execPath, ...program].map((one) => `'${one}'`).join(' ')),
      ),
    ),
});

// The same, of which the program is this file.
export const fluxdAt = (file: string): FluxdBy => fluxdBy([file]);

// An installed fluxd, by its starter.
export const installedAt = (starter: string): FluxdAt => ({
  run: (home, folder, ...args) => watched(home, folder, starter, args),
  typed: (home, folder, line) =>
    watched(home, folder, ...atTerminal(line.replaceAll('fluxd', `'${starter}'`))),
});

// From its sources, which takes it a while to load on a busy machine.
export const { run: fluxdProgram, typed: typedProgram, atRelay: fluxdAtRelay } = fluxdBy(sources);

// The same, with this folder first on its PATH.
export const fluxdWith = (home: string, folder: string, first: string): Running =>
  watched(home, folder, process.execPath, sources, { first });
