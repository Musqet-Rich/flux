import { spawnSync } from 'node:child_process';

// Written the same wherever it is asked: no time zone and no language of whoever asks.
const env = { LC_ALL: 'C', TZ: 'UTC0' };

// When the process with this number started, as `Thu_Dec_31_15_12_32_2026`, by which it is told from one
// that gets the same number later. The starter writes it the same way (starter.sh). Nothing if that cannot
// be found out, which does not mean that there is none.
export const startOfProcess = (pid: number): string | undefined => {
  const { stdout, status } = spawnSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
    encoding: 'utf8',
    env,
  });
  if (status !== 0) return undefined;
  const written = stdout.trim().replaceAll(/[^A-Za-z0-9]+/gu, '_');
  return written === '' ? undefined : written;
};
