import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import { emptyFolder } from './test/empty-folder.ts';
import { mustRun } from './test/rehearsal/must-run.ts';
import { pretendGh } from './test/rehearsal/pretend-gh.ts';

// The next `gh` on the PATH is a harmless one here.
const withNextGh = async (
  t: TestContext,
): Promise<{ pretend: string; env: Record<string, string> }> => {
  const folder = await emptyFolder(t);
  const next = join(folder, 'next');
  mkdirSync(next);
  writeFileSync(join(next, 'gh'), '#!/bin/sh\necho the next one\n', { mode: 0o755 });
  const variables = pretendGh.make(folder, folder);
  const programs = join(folder, 'programs');
  return { pretend: join(programs, 'gh'), env: { ...variables, PATH: `${programs}:${next}` } };
};

await test('nothing is asked of another gh, should the pretend one not run', async (t) => {
  const { pretend, env } = await withNextGh(t);
  pretendGh.checkIt(env);
  chmodSync(pretend, 0o644);
  assert.throws(() => {
    pretendGh.checkIt(env);
  }, /"gh" is not the pretend one here, so nothing is asked of it\. It says: the next one/u);
});

// Of what the service writes at each start.
const starts = (...versions: readonly string[]): string =>
  versions.map((one) => `2027-01-01 10:00:00 starting fluxd ${one}\nfluxd ${one}\n`).join('');

await test('a service that started the old version again is seen', () => {
  const [old, next] = ['3.0.0-rc.901', '3.0.0-rc.902'];
  mustRun(starts(old, next), next);
  for (const output of [starts(old, old), starts(old, next, old), '']) {
    assert.throws(() => {
      mustRun(output, next);
    }, /the version that the service started last/u);
  }
});
