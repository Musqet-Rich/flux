import type { ToPlace } from '../src/update/place-release.ts';
import { diskSteps } from './disk-steps.ts';

// Run as a program of its own by `killed-update.ts`. It does a whole update, and is killed ahead of
// the step on the disk with this number. With 0 it goes to the end and says how many there were.

const [, , order = '', at = ''] = process.argv;
const given = JSON.parse(order) as Pick<ToPlace, 'program' | 'env' | 'source' | 'keys'>;
const { findRelease } = await import('../src/update/find-release.ts');
const { placeRelease } = await import('../src/update/place-release.ts');

let steps = 0;
diskSteps(
  [
    'openSync',
    'writeFileSync',
    'fsyncSync',
    'closeSync',
    'renameSync',
    'mkdirSync',
    'mkdtempSync',
    'rmSync',
  ],
  () => {
    steps += 1;
    if (steps === Number(at)) process.kill(process.pid, 'SIGKILL');
  },
);
const { signal } = new AbortController();
const running = '3.0.0-rc.2';
const found = await findRelease({ ...given, running, highest: undefined, signal });
if (!found.ok) throw new TypeError(found.why);
const placing = await placeRelease({ ...given, running, signal, release: found.release });
if (!placing.ok) throw new TypeError(placing.says);
const switched = await placing.placed.switchTo();
if (!switched.ok) throw new TypeError(switched.says);
console.log(steps);
