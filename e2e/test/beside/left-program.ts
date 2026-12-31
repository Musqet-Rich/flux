import { spawnSync } from 'node:child_process';

import { processNumber } from '../process-number.ts';

export interface LeftProgram {
  readonly pid: number;
  readonly isRunning: () => boolean;
  readonly end: () => void;
}

export interface Machine {
  // When the process with this number started, and its command line. Empty if there is none.
  readonly look: (pid: number) => string;
  readonly kill: (pid: number) => void;
}

const here: Machine = {
  look: (pid) => {
    const args = ['-ww', '-o', 'lstart=,command=', '-p', String(pid)];
    const env = { ...process.env, LC_ALL: 'C' };
    const { error, stdout } = spawnSync('ps', args, { env, encoding: 'utf8' });
    if (error) throw error;
    return stdout.trim();
  },
  kill: (pid) => {
    process.kill(pid, 'SIGKILL');
  },
};

// A program that no longer belongs to whoever started it, by the number that it was written down with.
// To be called while it runs. Once it has ended the system may give its number to any other program, so
// it counts as this one only as long as its start and its command line are the same.
export const leftProgram = (told: string, { look, kill }: Machine = here): LeftProgram => {
  const pid = processNumber(told);
  const noted = look(pid);
  const isRunning = (): boolean => noted !== '' && look(pid) === noted;
  return {
    pid,
    isRunning,
    end: () => {
      if (isRunning()) kill(pid);
    },
  };
};
