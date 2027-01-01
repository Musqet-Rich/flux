import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onTestFinished } from 'vitest';

import { sources } from './fluxd-program.ts';

const pathOf = (file: string): string => fileURLToPath(new URL(file, import.meta.url));

const measuredArgs = ['--expose-gc', '--import', pathOf('say-what-is-held.ts'), ...sources];

// Gives the bytes it holds now.
export type Held = () => Promise<number>;

// fluxd as a program of its own that can be asked how much memory it holds, one question at a time.
// Killed after the test.
export const measuredFluxd = (home: string, folder: string, relay: string): Held => {
  const child = spawn(process.execPath, measuredArgs, {
    env: {
      ...process.env,
      // No test ever starts the Claude Code of whoever runs it.
      PATH: [pathOf('no-claude'), process.env['PATH'] ?? ''].join(delimiter),
      HOME: home,
      FLUXD_DATA: folder,
      FLUXD_RELAY: relay,
    },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  return async () => {
    const answer = once(child, 'message');
    child.send('held');
    const [bytes] = await answer;
    return Number(bytes);
  };
};
