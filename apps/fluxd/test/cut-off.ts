import type { DiskStep } from './disk-steps.ts';
import { diskSteps } from './disk-steps.ts';

const all: readonly DiskStep[] = [
  'openSync',
  'writeFileSync',
  'fsyncSync',
  'closeSync',
  'renameSync',
  'mkdirSync',
  'rmdirSync',
  'rmSync',
];

// Does something that is over when it returns, and from this step on the disk on nothing gets to the disk
// any more, as if the process had ended there. Gives how many steps it came to.
export const cutOff = (act: () => unknown, step = Number.POSITIVE_INFINITY): number => {
  let taken = 0;
  const end = diskSteps(all, () => {
    taken += 1;
    if (taken >= step) throw Object.assign(new TypeError('cut off'), { code: 'EIO' });
  });
  try {
    act();
  } catch (error) {
    if (taken < step) throw error;
  } finally {
    end();
  }
  return taken;
};
