import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import type { LeftProgram } from './left-program.ts';
import { leftProgram } from './left-program.ts';
import type { V2 } from './start-v2.ts';

export interface SessionOfV2 {
  readonly session: string;
  readonly worktree: string;
}

export interface WorkOfV2 {
  // A session in this repo that has had one turn, and left a program behind.
  readonly work: (v2: V2, branch: string) => Promise<SessionOfV2>;
  // The numbers of the programs that were left behind and still run.
  readonly left: () => number[];
}

export const workOfV2 = (t: TestContext, repo: string): WorkOfV2 => {
  const all: LeftProgram[] = [];
  // If the test ends before V2 has ended them.
  t.after(() => {
    for (const one of all) one.end();
  });
  return {
    left: () => all.filter((one) => one.isRunning()).map(({ pid }) => pid),
    work: async (v2, branch) => {
      const { ask, hears } = v2.device();
      const wanted = { repo, branch, harness: 'claude' };
      const made = (await ask('sessions.create', wanted)) as SessionOfV2;
      await ask('agent.send', { session: made.session, text: 'hello' });
      await hears(made.session, 'turn.ended');
      all.push(leftProgram(await readFile(join(made.worktree, 'left.pid'), 'utf8')));
      return made;
    },
  };
};
