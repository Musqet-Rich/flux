import { execFile } from 'node:child_process';

export interface AskProgram {
  readonly env?: Readonly<Record<string, string>>;
  readonly folder?: string;
  // Killed after that, as one that ignores being told to end would be waited for.
  readonly withinMs: number;
  // Killed at once by this.
  readonly signal?: AbortSignal | undefined;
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
  { env, folder, withinMs, signal }: AskProgram,
): Promise<ProgramAnswer> =>
  new Promise((resolve) => {
    if (signal?.aborted === true) {
      resolve({ output: '', ended: false });
      return;
    }
    const options = { env, cwd: folder, timeout: withinMs, killSignal: 'SIGKILL' } as const;
    try {
      const child = execFile(program, args, options, (error, output) => {
        signal?.removeEventListener('abort', kill);
        resolve({ output, ended: error === null });
      });
      // By hand, as Node's own way answers before the program is gone. What it has left running may
      // hold its output open.
      const kill = (): void => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        child.kill('SIGKILL');
      };
      signal?.addEventListener('abort', kill);
    } catch {
      resolve({ output: '', ended: false });
    }
  });
