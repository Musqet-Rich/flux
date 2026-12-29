import type { ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';

const programs = new Set<ChildProcess>();
const folders = new Set<string>();

// What is done after a test is not done if the test itself is ended, as by Ctrl-C.
process.once('exit', () => {
  for (const one of programs) one.kill('SIGKILL');
  for (const one of folders) {
    rmSync(one, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.once(signal, () => process.exit(1));
}

export const leaveNothing = {
  running: (program: ChildProcess): void => void programs.add(program),
  onDisk: (folder: string): void => void folders.add(folder),
};
