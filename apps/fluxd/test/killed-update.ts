import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

import type { UpdatableFluxd } from './updatable-fluxd.ts';
import { updatableFluxd } from './updatable-fluxd.ts';

const program = fileURLToPath(new URL('update-until-killed.ts', import.meta.url));

export interface KilledUpdate {
  readonly fluxd: UpdatableFluxd;
  // What the update said, which is how many steps it took, and the signal that ended it.
  readonly said: string;
  readonly signal: string | null;
}

// An update from rc.2 to rc.3, killed ahead of the step on the disk with this number. With 0 it goes to
// the end.
const at = async (step: number): Promise<KilledUpdate> => {
  const fluxd = await updatableFluxd();
  // Something for it to clear up too.
  fluxd.installed.script(`${fluxd.versions}/.new-abcdef/fluxd.mjs`, '');
  fluxd.installed.script(`${fluxd.versions}/3.0.0-rc.99/fluxd.mjs`, '');
  fluxd.publish('3.0.0-rc.3');
  const { source, keys, env, program: folder } = await fluxd.order();
  const order = JSON.stringify({ program: folder, env, source, keys });
  const child = spawn(process.execPath, [program, order, String(step)], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let said = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    said += text;
  });
  await once(child, 'close');
  return { fluxd, said, signal: child.signalCode };
};

// A folder that is removed is one step, so no kill comes in the middle of that. Hence an old version is first
// renamed (clear-versions.ts), and only the number of steps holds that.
// How many there are. Whoever changes an update counts anew, so that none is left out.
const count = 74;

export const killedUpdate = { at, count, steps: Array.from({ length: count }, (_, n) => n + 1) };
