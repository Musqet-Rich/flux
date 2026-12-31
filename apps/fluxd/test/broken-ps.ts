import child from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

// From now on `ps` fails in this process for each question that this picks by its arguments. Gives what
// ends it.
export const brokenPs = (isBroken: (args: readonly string[]) => boolean): (() => void) => {
  const { execFile, spawnSync } = child;
  for (const [name, original] of Object.entries({ execFile, spawnSync })) {
    const ask = original as (...given: unknown[]) => unknown;
    Object.assign(child, {
      [name]: (file: string, args: readonly string[], ...more: unknown[]) =>
        ask(file === '/bin/ps' && isBroken(args) ? '/none/ps' : file, args, ...more),
    });
  }
  syncBuiltinESMExports();
  return () => {
    Object.assign(child, { execFile, spawnSync });
    syncBuiltinESMExports();
  };
};
