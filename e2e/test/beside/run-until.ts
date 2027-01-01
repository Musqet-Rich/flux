import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import type { TestContext } from 'node:test';

import { leaveNothing } from '../leave-nothing.ts';
import { processNumber } from '../process-number.ts';
import type { InTime } from './in-time.ts';
import { inTime } from './in-time.ts';

export interface Ready {
  readonly pid: number;
  readonly child: ChildProcess;
  readonly found: string;
  readonly ended: Promise<unknown>;
  // For what is waited for of this program.
  readonly inTime: InTime;
}

const mostLines = 40;

// Runs a program of V2 until it says that it is ready.
export const runUntil = async (
  t: TestContext,
  env: Readonly<Record<string, string>>,
  args: readonly string[],
  ready: RegExp,
  limit?: number,
): Promise<Ready> => {
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  // The daemon ends its agents at this signal.
  leaveNothing.running(child, 'SIGTERM');
  t.after(() => {
    child.kill('SIGKILL');
  });
  const ended = once(child, 'exit');
  const last: string[] = [];
  const keep = (line: string): void => {
    last.push(line);
    if (last.length > mostLines) last.shift();
  };
  const isReady = Promise.withResolvers<string>();
  createInterface({ input: child.stdout })
    .on('line', (line) => {
      keep(line);
      const found = ready.exec(line);
      if (found) isReady.resolve(found[1] ?? '');
    })
    .once('close', () => {
      isReady.reject(new TypeError(`V2 ended without saying ${String(ready)}`));
    });
  createInterface({ input: child.stderr }).on('line', (line) => {
    keep(line);
    console.error(line);
  });
  const wait = inTime(() => last.join('\n'), limit);
  const found = await wait(`V2 says ${String(ready)}`, isReady.promise);
  return { pid: processNumber(child.pid), child, found, ended, inTime: wait };
};
