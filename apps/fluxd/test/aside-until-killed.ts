import { aside } from '../src/aside/aside.ts';
import { diskSteps } from './disk-steps.ts';

// Run as a program of its own by `cut-off-moves.test.ts`. It puts back the last box that was set aside from
// this data folder, and is killed ahead of the move of a file with this number.

const [, , folder = '', at = ''] = process.argv;

let moves = 0;
diskSteps(['renameSync'], () => {
  moves += 1;
  if (moves === Number(at)) process.kill(process.pid, 'SIGKILL');
});
aside.putBack(folder);
