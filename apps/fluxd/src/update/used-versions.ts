import { execFile } from 'node:child_process';

// Tells whether a process on this machine has a version's folder in what it was started with: a fluxd, or
// a program that an agent was told to call there. If that cannot be found out, all of them count as used.
export const usedVersions = (versions: string): Promise<(name: string) => boolean> =>
  new Promise((resolve) => {
    execFile(
      '/bin/ps',
      ['-axww', '-o', 'args='],
      { encoding: 'utf8', maxBuffer: 67_108_864, timeout: 10_000 },
      (error, stdout) => {
        resolve((name) => error !== null || stdout.includes(`${versions}/${name}/`));
      },
    );
  });
