import type { ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';

const programs = new Map<ChildProcess, NodeJS.Signals>();
const folders = new Set<string>();

// What is done after a test is not done if the test itself is ended, as by Ctrl-C.
process.once('exit', () => {
  for (const [one, signal] of programs) one.kill(signal);
  for (const one of folders) {
    rmSync(one, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.once(signal, () => process.exit(1));
}

export const leaveNothing = {
  // One that has started others of its own needs a signal at which it ends them.
  running: (program: ChildProcess, signal: NodeJS.Signals = 'SIGKILL'): void =>
    void programs.set(program, signal),
  onDisk: (folder: string): void => void folders.add(folder),
};
