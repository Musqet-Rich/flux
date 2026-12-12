import type { ChildProcess } from 'node:child_process';

// An agent process's end, told to `listeners` once and resolved with its code. A process that never
// started (its binary missing) emits `error` and never `exit`: it is reported as an exit with no
// code, so whatever waits on it (a turn, a nudge sequence) ends rather than staying `running` for
// good (architecture.md § Harness traps).
export const childExit = (
  child: ChildProcess,
  listeners: ((code: number | null) => void)[],
): Promise<number | null> =>
  new Promise((resolve) => {
    let done = false;
    const end = (code: number | null): void => {
      if (done) return;
      done = true;
      for (const listener of listeners) listener(code);
      resolve(code);
    };
    child.once('exit', end);
    child.on('error', () => {
      if (child.pid === undefined) end(null);
    });
  });
