import type { ChildProcessByStdio } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Readable, Writable } from 'node:stream';
import type { TestContext } from 'node:test';

import { built } from '../built.ts';
import { thrownAwayMac } from './beside/thrown-away-mac.ts';
import { leaveNothing } from './leave-nothing.ts';
import { processNumber } from './process-number.ts';

export interface Program {
  readonly pid: number;
  child: ChildProcessByStdio<Writable, Readable, null>;
  // Everything it wrote until this is in it. Fails if it ends without that.
  until: (text: string) => Promise<string>;
  type: (line: string) => void;
  ended: Promise<unknown>;
}

type Env = Record<string, string>;

const watched = (t: TestContext, env: Env, command: string, args: readonly string[]): Program => {
  const child = spawn(command, args, { env, stdio: ['pipe', 'pipe', 'inherit'] });
  leaveNothing.running(child);
  t.after(() => {
    child.kill('SIGKILL');
  });
  let out = '';
  let changed = Promise.withResolvers<void>();
  const change = (): void => {
    changed.resolve();
    changed = Promise.withResolvers();
  };
  let isOver = false;
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    out += text;
    change();
  });
  const ended = once(child, 'close').then(() => {
    isOver = true;
    change();
    return child.exitCode;
  });
  const until = async (text: string): Promise<string> => {
    if (out.includes(text)) return out;
    if (isOver) throw new TypeError(`it ended without saying "${text}". It said:\n${out}`);
    await changed.promise;
    return until(text);
  };
  const type = (line: string): void => {
    child.stdin.write(`${line}\n`);
  };
  return { pid: processNumber(child.pid), child, until, type, ended };
};

// Gives a line of a shell a real terminal, as `apps/fluxd/test/fluxd-program.ts` does, which says
// why the two systems differ.
const atTerminal = (line: string): [string, string[]] =>
  process.platform === 'darwin'
    ? ['bash', ['-c', 'script -q /dev/null sh -c "$1" < <(cat 2> /dev/null)', 'bash', line]]
    : ['script', ['-qec', line, '/dev/null']];

export const program = {
  // Any other one.
  watched,
  // A line of a shell, typed at a real terminal.
  line: (t: TestContext, env: Env, line: string): Program => watched(t, env, ...atTerminal(line)),
  // What came of one that ends by itself, as it was on the screen.
  result: async ({ ended, until }: Program): Promise<{ status: unknown; said: string }> => {
    const status = await ended;
    return { status, said: (await until('')).replaceAll('\r\n', '\n') };
  },
  // The built fluxd, or a copy of it, once it runs.
  fluxd: async (t: TestContext, env: Env, file = built('fluxd')): Promise<Program> => {
    const fluxd = watched(t, env, process.execPath, [file]);
    await fluxd.until('data folder');
    return fluxd;
  },
  // A command for the fluxd that runs, typed at a real terminal.
  typed: (t: TestContext, env: Env, command: string): Program => {
    // The built one has the real launchctl, and only these ask for it.
    if (/^(?:service|remove)\b/u.test(command.trim())) thrownAwayMac();
    return watched(t, env, ...atTerminal(`'${process.execPath}' '${built('fluxd')}' ${command}`));
  },
};
