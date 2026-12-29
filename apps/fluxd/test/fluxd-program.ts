import type { ChildProcessByStdio } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { onTestFinished } from 'vitest';

const program = fileURLToPath(new URL('../src/index.ts', import.meta.url));

export interface Running {
  child: ChildProcessByStdio<Writable, Readable, Readable>;
  // Everything it wrote until this is in it.
  until: (text: string) => Promise<string>;
  ended: Promise<{ code: number | null; signal: string | null; out: string; error: string }>;
  // All that it has said so far of what is wrong. `ended` leaves out that the relay is away, as it
  // nearly always is here.
  errors: () => string;
}

// Gives a line of a shell a real terminal, for its output and for the keyboard: what comes here is
// what is typed. A Mac's `script` takes no socket, which is what Node gives, so there it gets a
// pipe. Not on Linux: its bash waits for the `cat`, which waits for the end of what is typed.
const atTerminal = (line: string): [string, string[]] =>
  process.platform === 'darwin'
    ? ['bash', ['-c', 'script -q /dev/null sh -c "$1" < <(cat 2> /dev/null)', 'bash', line]]
    : ['script', ['-qec', line, '/dev/null']];

const watched = (
  home: string,
  folder: string,
  command: string,
  args: readonly string[],
  relay = 'http://127.0.0.1:9',
): Running => {
  const child = spawn(command, args, {
    env: { ...process.env, HOME: home, FLUXD_DATA: folder, FLUXD_RELAY: relay },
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
  const ended = (async () => {
    await once(child, 'close');
    return {
      code: child.exitCode,
      signal: child.signalCode,
      out,
      error: error.replace(/^fluxd: the relay cannot be reached\..*\n/mu, ''),
    };
  })();
  return { child, until, ended, errors: () => error };
};

// fluxd as a program, on this data folder and with a relay on this machine that is not there.
// Killed after the test if it still runs.
export const fluxdProgram = (home: string, folder: string, ...args: readonly string[]): Running =>
  watched(home, folder, process.execPath, [program, ...args]);

// The same, at a relay that is there.
export const fluxdAtRelay = (home: string, folder: string, relay: string): Running =>
  watched(home, folder, process.execPath, [program], relay);

// The same, typed as a line of a shell at a real terminal, in which `fluxd` stands for the program.
// What is written to it comes from the keyboard.
export const typedProgram = (home: string, folder: string, line: string): Running =>
  watched(
    home,
    folder,
    ...atTerminal(line.replaceAll('fluxd', `'${process.execPath}' '${program}'`)),
  );
