import { execFile, type ExecException } from 'node:child_process';

export interface ToTry {
  readonly node: string;
  // The program of the version.
  readonly file: string;
  readonly version: string;
  readonly env: NodeJS.ProcessEnv;
  readonly within: number;
  readonly signal: AbortSignal;
}

const reasonOf = ({ code, signal, killed }: ExecException): string => {
  if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'It said too much.';
  if (killed === true) return 'It took too long.';
  return `It ended with ${String(signal ?? code)}.`;
};

// Starts a version once, only to have it say which one it is. It is given no data folder that it could
// open. Gives what is wrong as a sentence, or nothing. Every later version has to answer as this one does.
export const tryVersion = ({
  node,
  file,
  version,
  env,
  within,
  signal,
}: ToTry): Promise<string | undefined> =>
  new Promise<string | undefined>((resolve) => {
    execFile(
      node,
      [file, '--version'],
      {
        cwd: '/',
        env: { ...env, FLUXD_DATA: '/dev/null/none' },
        encoding: 'utf8',
        timeout: within,
        killSignal: 'SIGKILL',
        maxBuffer: 65_536,
        signal,
      },
      (error, stdout) => {
        const isRight = stdout.startsWith(`fluxd ${version},`);
        const other = isRight ? undefined : 'It did not say its version.';
        resolve(error === null ? other : reasonOf(error));
      },
    );
  });
