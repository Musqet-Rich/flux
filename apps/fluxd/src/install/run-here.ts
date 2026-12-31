import { spawnSync } from 'node:child_process';

// Runs a program at this terminal, but for what is typed: the script may come from there. Gives whether
// it did what it was asked.
export const runHere = (
  program: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): boolean =>
  spawnSync(program, args, { env, stdio: ['ignore', 'inherit', 'inherit'] }).status === 0;
