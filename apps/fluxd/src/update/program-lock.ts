import { closeSync, openSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { startOfProcess } from './start-of-process.ts';

// Whoever changes what is installed does it alone: an update, and the way back, which is a shell script
// (starter.sh) that does the same as this file. Node has no lock that a shell can take, so each puts an
// empty file into the program's folder, named after its process. Only then it looks for others. If there is
// one of a process that runs, it takes its own away and gives up. So of two at once the later look finds
// the other, always, and at the worst both give up. A file is only ever of one process, so that of a dead
// one can be taken away by anybody at any time.
// On Linux `ps` works out when a process started from the clock. If somebody sets that while the lock is held,
// its holder looks like another process, and the lock is taken from it.

const pattern = /^\.lock-(\d{1,10})-([A-Za-z0-9_]+)$/u;

const runs = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // One of another user has the number by now, or nobody has.
    return false;
  }
};

// Whether the process that made it is still there. If that cannot be found out, it counts as there.
const isAlive = (pid: number, started: string): boolean =>
  runs(pid) && (startOfProcess(pid) ?? started) === started;

const isAnyOther = (program: string, own: string): boolean => {
  let isThere = false;
  for (const name of readdirSync(program)) {
    const [, pid, started = ''] = pattern.exec(name) ?? [];
    if (pid === undefined || name === own) continue;
    if (isAlive(Number(pid), started)) isThere = true;
    else rmSync(join(program, name), { force: true });
  }
  return isThere;
};

// Those that this process has. Its file alone does not say so, as a disk can refuse to take one away.
const held = new Set<string>();

// Gives what lets go of it, or nothing if somebody else has it, this process too. Throws what the system
// says if there can be no file.
export const programLock = (program: string): (() => void) | undefined => {
  const started = startOfProcess(process.pid);
  if (started === undefined) throw new TypeError('ps does not say when this process started');
  const own = `.lock-${String(process.pid)}-${started}`;
  const path = join(program, own);
  if (held.has(path)) return undefined;
  closeSync(openSync(path, 'w', 0o600));
  held.add(path);
  let isMine = true;
  const release = (): void => {
    if (!isMine) return;
    isMine = false;
    held.delete(path);
    try {
      rmSync(path, { force: true });
    } catch {
      // What was done under it is done. The file is taken again by this process, and counts no longer
      // than it runs.
    }
  };
  try {
    if (!isAnyOther(program, own)) return release;
  } catch (error) {
    release();
    throw error;
  }
  release();
  return undefined;
};
