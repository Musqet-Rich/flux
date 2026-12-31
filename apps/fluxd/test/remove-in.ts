import { execFile } from 'node:child_process';
import { join } from 'node:path';

import type { RemoveGiven } from './remove-entry.ts';
import type { RemoveWorld } from './remove-world.ts';

export interface RemoveEnded {
  readonly out: string;
  readonly signal: unknown;
}

// `fluxd remove` in a program of its own, which is killed ahead of this step on the disk.
export const removeIn = (
  { home, places, launchctl }: RemoveWorld,
  killAt?: number,
): Promise<RemoveEnded> =>
  new Promise((resolve) => {
    const given: RemoveGiven = { home, places, launchctl, ...(killAt !== undefined && { killAt }) };
    const env = { ...process.env, REMOVE_TEST: JSON.stringify(given) };
    const entry = join(import.meta.dirname, 'remove-entry.ts');
    execFile(process.execPath, [entry], { env }, (error, stdout) => {
      resolve({ out: stdout, signal: error?.signal });
    });
  });
