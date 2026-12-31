import { appendFileSync } from 'node:fs';

import { diskSteps } from './disk-steps.ts';

const { KILL_ASIDE_AT: at, COUNT_ASIDE: counted } = process.env;

// The number of the step on the disk of `fluxd data aside` ahead of which all is killed. Each step adds a
// sign to the file `COUNT_ASIDE`.
export const killsAt = Number(at);

if (process.argv[2] === 'data') {
  let steps = 0;
  diskSteps(['openSync', 'mkdirSync', 'renameSync', 'rmSync', 'rmdirSync', 'closeSync'], () => {
    steps += 1;
    if (steps === killsAt) process.kill(0, 'SIGKILL');
    if (counted !== undefined) appendFileSync(counted, '.');
  });
}
