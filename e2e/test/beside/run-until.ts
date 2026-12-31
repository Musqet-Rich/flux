import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import type { TestContext } from 'node:test';

import { leaveNothing } from '../leave-nothing.ts';
import { processNumber } from '../process-number.ts';

export interface Ready {
  readonly pid: number;
  readonly child: ChildProcess;
  readonly found: string;
  readonly ended: Promise<unknown>;
}

// Runs a program of V2 until it says that it is ready.
export const runUntil = async (
  t: TestContext,
  env: Readonly<Record<string, string>>,
  args: readonly string[],
  ready: RegExp,
): Promise<Ready> => {
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'inherit'] });
  // The daemon ends its agents at this signal.
  leaveNothing.running(child, 'SIGTERM');
  t.after(() => {
    child.kill('SIGKILL');
  });
  const ended = once(child, 'exit');
  for await (const line of createInterface({ input: child.stdout })) {
    const found = ready.exec(line);
    if (found) {
      child.stdout.resume();
      return { pid: processNumber(child.pid), child, found: found[1] ?? '', ended };
    }
  }
  throw new TypeError(`V2 ended without saying ${String(ready)}`);
};
