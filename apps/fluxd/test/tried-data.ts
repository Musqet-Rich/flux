import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { ToRemove } from '../src/remove/to-remove.ts';
import { StartError } from '../src/start-error.ts';
import type { DataWorld } from './data-world.ts';

export interface Tried {
  // Nothing if it stopped with what it `said`.
  readonly code: number | undefined;
  readonly said: string;
  readonly screen: string;
}

// `fluxd remove --with-data` that may stop on the way, with all that was shown until then.
export const triedData = async (
  world: DataWorld,
  answer?: () => boolean | Promise<boolean>,
  how: Partial<ToRemove> = {},
): Promise<Tried> => {
  let screen = '';
  const print = (text: string): void => {
    screen += text;
  };
  try {
    const { code } = await world.removeData(answer, { ...how, print });
    return { code, said: '', screen };
  } catch (error) {
    if (!(error instanceof StartError)) throw error;
    return { code: undefined, said: error.message, screen };
  }
};

export const put = (path: string, text = 'x'): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

// From now on git ignores these in all worktrees of the clone.
export const ignoring = ({ main }: DataWorld, ...names: readonly string[]): void => {
  put(join(main, '.git/info/exclude'), `${names.join('\n')}\n`);
};
