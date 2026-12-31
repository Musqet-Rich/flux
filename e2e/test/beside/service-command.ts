import { spawnSync } from 'node:child_process';

import type { Machine } from './thrown-away-mac.ts';
import { thrownAwayMac } from './thrown-away-mac.ts';

export interface Said {
  readonly status: number | null;
  readonly said: string;
}
type Env = Readonly<Record<string, string | undefined>>;
type Run = (program: string, args: readonly string[], env: Env) => Said;

const really: Run = (program, args, env) => {
  const { status, stdout, stderr, error } = spawnSync(program, args, { env, encoding: 'utf8' });
  if (error) throw error;
  return { status, said: `${stdout}${stderr}` };
};

// Whatever asks launchd something, or has V2 change its service, goes through here: V2's has one name
// for each user, so anywhere else it could be the one that somebody uses. The machine and the run are
// others in the test of this alone.
export const serviceCommand = (
  program: string,
  args: readonly string[],
  env: Env = process.env,
  { machine = process, run = really }: { machine?: Machine; run?: Run } = {},
): Said => {
  thrownAwayMac(machine);
  return run(program, args, env);
};
