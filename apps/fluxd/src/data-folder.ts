import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

// Where fluxd keeps everything it owns. Never V2's folder: both run on one box (ADR 0065).
// An empty FLUXD_DATA counts as unset; it would otherwise mean the current directory.
export const dataFolder = (env: NodeJS.ProcessEnv, home: string = homedir()): string => {
  const override = env['FLUXD_DATA'];
  return override === undefined || override === '' ? join(home, '.fluxd') : resolve(override);
};
