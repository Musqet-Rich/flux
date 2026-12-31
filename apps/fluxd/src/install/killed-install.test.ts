// @full-writes
import { readdirSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';

import { cutOffInstall } from '../../test/cut-off-install.ts';
import { bundled } from '../../test/install-script.ts';
import { installWorld, version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';
import { inBatches } from '../repos/in-batches.ts';

// An installation that is killed ahead of each step on the disk.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

test('this is how many steps there are', async () => {
  const world = await installWorld(installer);
  const { out } = await world.direct({ isCounted: true });
  expect(out).toContain(`\n${cutOffInstall.counted}\n`);
});

test.each(cutOffInstall.kills)(
  'killed ahead of step $first and others: all is in the list, and typed again it is done',
  async ({ steps }) => {
    await inBatches(steps, 3, async (killAt) => {
      const { world, signal, unnamed, isDone } = await cutOffInstall.at(installer, { killAt });
      expect({ killAt, signal, unnamed }).toEqual({ killAt, signal: 'SIGKILL', unnamed: [] });
      const again = await world.type();
      expect(again).toMatchObject({ code: 0, error: '' });
      expect(again.out.includes('installed already')).toBe(isDone);
      looksInstalled(world);
      expect(readdirSync(world.places.versions)).toEqual([version]);
    });
  },
  20_000,
);
