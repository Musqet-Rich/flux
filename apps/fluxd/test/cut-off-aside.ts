import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { boxedWorld } from './boxed-world.ts';
import type { InstallWorld } from './install-world.ts';

export interface CutOffAside {
  readonly world: InstallWorld;
  readonly signal: string | null;
  // What the line without a word says next, if it does not install.
  readonly says: string;
  // The code of the last line that was typed.
  readonly code: number | null;
}

const args = ['--set-aside'];

// `--set-aside` is killed ahead of this step of the move, with all that was started at that terminal. Then
// the same line is typed without the word, and once more with it if that is asked for.
const at = async (installer: string, fluxd: string, killAt: number): Promise<CutOffAside> => {
  const world = await boxedWorld(installer, fluxd);
  const { signal } = await world.direct({ args, env: { KILL_ASIDE_AT: String(killAt) } });
  const plain = await world.type();
  if (plain.code === 0) return { world, signal, says: '', code: 0 };
  const { code } = await world.type({ args });
  return { world, signal, says: plain.error, code };
};

const steps = async (installer: string, fluxd: string): Promise<number> => {
  const world = await boxedWorld(installer, fluxd);
  const file = join(world.home, '..', 'counted');
  await world.direct({ args, env: { COUNT_ASIDE: file } });
  return existsSync(file) ? readFileSync(file, 'utf8').length : 0;
};

const boxes = ({ home }: InstallWorld): string[] =>
  readdirSync(home).filter((name) => name.startsWith('.fluxd.aside-'));

export const cutOffAside = { at, steps, boxes };
