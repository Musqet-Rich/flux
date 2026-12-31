import { appendFileSync, globSync, readFileSync } from 'node:fs';

import { runInstall, type ToRun } from '../src/install/run-install.ts';
import { brokenPs } from './broken-ps.ts';
import { type DiskStep, diskSteps } from './disk-steps.ts';

// The entry of the installer that tests put into a script in place of the real one: only through it can
// an installer be sent elsewhere for its release, trust other keys and be killed at a step.

interface Given extends Omit<ToRun, 'temp'> {
  // It is killed ahead of the step on the disk with this number.
  readonly killAt?: number;
  // The disk is full from this one on, of those that take room.
  readonly fullFrom?: number;
  // Says at the end how many steps there were.
  readonly isCounted?: boolean;
  // The disk does not keep the program as it was written.
  readonly isSpoilt?: boolean;
  // Says at the end how much it could read of what the script came by.
  readonly isReading?: boolean;
  // There is no `ps`.
  readonly isWithoutPs?: boolean;
}

const {
  killAt,
  fullFrom,
  isCounted = false,
  isSpoilt = false,
  isReading = false,
  isWithoutPs = false,
  ...about
} = JSON.parse(process.env['INSTALL_TEST'] ?? '') as Given;
const takingRoom: readonly DiskStep[] = [
  'writeFileSync',
  'mkdirSync',
  'mkdtempSync',
  'symlinkSync',
];
const all: readonly DiskStep[] = [
  ...takingRoom,
  'openSync',
  'fsyncSync',
  'closeSync',
  'renameSync',
  'rmSync',
  'chmodSync',
];
const steps = { all: 0, takingRoom: 0 };
if (killAt !== undefined || fullFrom !== undefined || isCounted) {
  diskSteps(all, (name) => {
    steps.all += 1;
    if (steps.all === killAt) process.kill(process.pid, 'SIGKILL');
    if (!takingRoom.includes(name)) return;
    steps.takingRoom += 1;
    if (fullFrom !== undefined && steps.takingRoom >= fullFrom) {
      throw Object.assign(new Error('made up'), { code: 'ENOSPC' });
    }
  });
}
if (isSpoilt) {
  diskSteps(['closeSync'], () => {
    const home = process.env['HOME'] ?? '';
    const copies = globSync('.local/share/fluxd/versions/.new-*/fluxd.mjs', { cwd: home });
    for (const copy of copies) appendFileSync(`${home}/${copy}`, ' ');
  });
}
if (isWithoutPs) brokenPs(() => true);
await runInstall({ ...about, temp: import.meta.dirname });
if (isCounted) {
  console.log(`${String(steps.all)} steps, ${String(steps.takingRoom)} that take room`);
}
if (isReading) console.log(`${String(readFileSync(0).length)} bytes read`);
