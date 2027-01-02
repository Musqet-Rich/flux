import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

export type DiskStep =
  | 'openSync'
  | 'writeFileSync'
  | 'fsyncSync'
  | 'closeSync'
  | 'renameSync'
  | 'mkdirSync'
  | 'mkdtempSync'
  | 'rmdirSync'
  | 'chmodSync'
  | 'symlinkSync'
  | 'rmSync'
  | 'unlinkSync';

// From now on `before` is called ahead of each of these in this process, and what it throws comes out of
// the step, which is then not done. Gives what ends it.
export const diskSteps = (
  names: readonly DiskStep[],
  before: (name: DiskStep) => void,
): (() => void) => {
  const originals = Object.fromEntries(names.map((name) => [name, fs[name]]));
  for (const name of names) {
    const original = fs[name] as (...given: unknown[]) => unknown;
    Object.assign(fs, {
      [name]: (...given: unknown[]) => {
        before(name);
        return original(...given);
      },
    });
  }
  syncBuiltinESMExports();
  return () => {
    Object.assign(fs, originals);
    syncBuiltinESMExports();
  };
};
