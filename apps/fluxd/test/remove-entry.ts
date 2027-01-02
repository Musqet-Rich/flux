import { removeFluxd } from '../src/remove/remove-fluxd.ts';
import type { InstallWorld } from './install-world.ts';
import { type DiskStep, diskSteps } from './disk-steps.ts';
import { toRemoveThere } from './to-remove-there.ts';

// `fluxd remove` in a program of its own, so that a test can kill it ahead of a step on the disk.

export interface RemoveGiven extends Pick<InstallWorld, 'home' | 'places' | 'launchctl'> {
  readonly killAt?: number;
  // With the data too, and git as it is with these. Then the question gets a yes.
  readonly withData?: Readonly<Record<string, string>>;
}

const { killAt, withData, ...world } = JSON.parse(process.env['REMOVE_TEST'] ?? '') as RemoveGiven;
const all: readonly DiskStep[] = [
  'writeFileSync',
  'mkdirSync',
  'mkdtempSync',
  'openSync',
  'renameSync',
  'rmSync',
  'rmdirSync',
  'unlinkSync',
];
let steps = 0;
diskSteps(all, () => {
  steps += 1;
  if (steps === killAt) process.kill(process.pid, 'SIGKILL');
});
const code = await removeFluxd({
  ...toRemoveThere(world, () => {}),
  ...(withData !== undefined && {
    env: withData,
    isWithData: true,
    askForGood: () => Promise.resolve(true),
  }),
});
console.log(`${String(code)} after ${String(steps)} steps`);
