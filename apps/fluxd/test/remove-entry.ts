import { removeFluxd } from '../src/remove/remove-fluxd.ts';
import type { InstallWorld } from './install-world.ts';
import { type DiskStep, diskSteps } from './disk-steps.ts';
import { toRemove } from './remove-world.ts';

// `fluxd remove` in a program of its own, so that a test can kill it ahead of a step on the disk.

export interface RemoveGiven extends Pick<InstallWorld, 'home' | 'places' | 'launchctl'> {
  readonly killAt?: number;
}

const { killAt, ...world } = JSON.parse(process.env['REMOVE_TEST'] ?? '') as RemoveGiven;
const all: readonly DiskStep[] = [
  'writeFileSync',
  'mkdirSync',
  'mkdtempSync',
  'openSync',
  'renameSync',
  'rmSync',
  'rmdirSync',
];
let steps = 0;
diskSteps(all, () => {
  steps += 1;
  if (steps === killAt) process.kill(process.pid, 'SIGKILL');
});
const code = await removeFluxd(toRemove(world, () => {}));
console.log(`${String(code)} after ${String(steps)} steps`);
