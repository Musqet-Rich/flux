import { execFile } from 'node:child_process';

// Undefined when it is not there, is something else than Claude Code, or does not say in time. It
// answers this without a sign-in and without reading any settings.
export const claudeVersion = (
  program: string,
  env: Readonly<Record<string, string>>,
  withinMs = 10_000,
): Promise<string | undefined> =>
  new Promise((resolve) => {
    const options = { env, timeout: withinMs, killSignal: 'SIGKILL' } as const;
    execFile(program, ['--version'], options, (_, output) => {
      resolve(/^(\d+\.\d+\.\d+)\S* \(Claude Code\)/u.exec(output)?.[1]);
    });
  });
