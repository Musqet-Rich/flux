// @full-writes
import { readdirSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';

import { cutOffAside } from '../../test/cut-off-aside.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';
import { inBatches } from '../repos/in-batches.ts';

// `--set-aside` that is killed ahead of each step on the disk while the box moves.

let [installer, fluxd] = ['', ''];
beforeAll(async () => {
  [installer, fluxd] = await Promise.all([
    bundled('test/install-entry.ts', version),
    bundled('test/killed-aside-entry.ts', version),
  ]);
});

// Whoever changes the move counts anew.
const last = 22;
const parts = 4;

test('this is how many steps there are', async () => {
  expect(await cutOffAside.steps(installer, fluxd)).toBe(last);
});

test.each(Array.from({ length: parts }, (_, part) => part + 1))(
  'killed ahead of step %i and others: a line goes on, and one box is aside, all of it',
  async (first) => {
    const steps = Array.from({ length: last }, (_, at) => at + 1);
    const its = steps.filter((step) => step % parts === first % parts);
    await inBatches(its, 3, async (killAt) => {
      const { world, signal, says, code } = await cutOffAside.at(installer, fluxd, killAt);
      expect({ killAt, signal, code }).toEqual({ killAt, signal: 'SIGKILL', code: 0 });
      expect(says).toMatch(/^$|--set-aside\n$/u);
      looksInstalled(world);
      expect(cutOffAside.boxes(world)).toEqual(['.fluxd.aside-1']);
      expect(readdirSync(`${world.data}.aside-1`).toSorted()).toEqual([
        'data-format',
        'key',
        'members.db',
      ]);
    });
  },
  20_000,
);
