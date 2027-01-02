import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import type { TestContext } from 'node:test';

import type { MadeUpBox } from './made-up-box.ts';
import { type Program, program } from './program.ts';
import { twoVersions } from './two-versions.ts';

export interface RunningVersion {
  // Ends the fluxd that runs, and starts the later version in its place.
  readonly update: () => Promise<void>;
  // Types `fluxd update --back`, and does the same with the version before.
  readonly goBack: () => Promise<void>;
  // A command, typed at a real terminal. Never `remove` or `service`: a published version has next to nothing
  // in it that keeps it in the temp folder.
  readonly typed: (command: 'pair' | 'update --back') => Program;
}

// The fluxd of this box, which is the version before at first (`two-versions.ts`).
export const runningVersion = async (t: TestContext, box: MadeUpBox): Promise<RunningVersion> => {
  const { before, later, isPublished, starter, putInForce } = await twoVersions(box);
  t.diagnostic(`the version before is ${isPublished ? before : 'this build too'}`);
  const start = async (version: string): Promise<Program> => {
    const fluxd = program.watched(t, box.env, starter, []);
    await fluxd.until('data folder');
    const args = execFileSync('ps', ['-ww', '-o', 'args=', '-p', String(fluxd.pid)]);
    assert.ok(String(args).includes(`/versions/${version}/fluxd.mjs`), String(args));
    return fluxd;
  };
  let fluxd = await start(before);
  const goOnWith = async (version: string): Promise<void> => {
    fluxd.child.kill('SIGTERM');
    assert.equal(await fluxd.ended, 0);
    fluxd = await start(version);
  };
  const typed: RunningVersion['typed'] = (command) =>
    program.line(t, box.env, `'${starter}' ${command}`);
  return {
    typed,
    update: async () => {
      await putInForce();
      await goOnWith(later);
    },
    goBack: async () => {
      const { status, said } = await program.result(typed('update --back'));
      assert.equal(status, 0, said);
      assert.ok(said.startsWith(`fluxd ${before} is in force again, in place of ${later}.`), said);
      await goOnWith(before);
    },
  };
};
