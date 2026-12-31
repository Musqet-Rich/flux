// @full-writes
import { beforeAll, expect, test } from 'vitest';

import { countMend, killInPart, mendCases, stepsIn } from '../../test/cut-off-mend.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';

// The version in force is damaged but still starts, and the same one comes into its place.
// It is killed ahead of each step on the disk. After that a fluxd starts, and the same line finishes it.

const one = mendCases.damaged;

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

test('this is how many steps there are', async () => {
  expect(await countMend(installer, one)).toContain(`\n${String(one.count)} steps, `);
});

test('killed ahead of each of them, a fluxd starts, and typed again it is done', async () => {
  const many = 5;
  const all = await Promise.all(
    Array.from({ length: many }, (_, part) => killInPart(installer, one, { part, many })),
  );
  expect(all.flatMap(({ wrong }) => wrong)).toEqual([]);
  expect(all.reduce((sum, { did }) => sum + did, 0)).toBe(stepsIn(one));
}, 180_000);
