import { execFile } from 'node:child_process';

export interface AskProgram {
  readonly env?: Readonly<Record<string, string>>;
  readonly folder?: string;
  // Killed after that, as one that ignores being told to end would be waited for.
  readonly withinMs: number;
}

export interface ProgramAnswer {
  readonly output: string;
  // Whether it ended by itself and with the exit code 0.
  readonly ended: boolean;
}

// Runs a program that says one thing and ends. One that cannot be started says nothing. Never
// rejects: Node's own error can hold the environment, and with it a password.
export const askProgram = (
  program: string,
  args: readonly string[],
  { env, folder, withinMs }: AskProgram,
): Promise<ProgramAnswer> =>
  new Promise((resolve) => {
    const options = { env, cwd: folder, timeout: withinMs, killSignal: 'SIGKILL' } as const;
    try {
      execFile(program, args, options, (error, output) => {
        resolve({ output, ended: error === null });
      });
    } catch {
      resolve({ output: '', ended: false });
    }
  });
