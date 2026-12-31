// @full-writes
import { existsSync, readdirSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';

import { cutOffInstall } from '../../test/cut-off-install.ts';
import { bundled } from '../../test/install-script.ts';
import { installWorld, version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';
import { inBatches } from '../repos/in-batches.ts';

// A disk that is full from each step on.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

test.each(cutOffInstall.full)(
  'full from step $first and others on: it says so, and with room it is done',
  async ({ steps }) => {
    await inBatches(steps, 3, async (fullFrom) => {
      const { world, isDone, ...ended } = await cutOffInstall.at(installer, { fullFrom });
      expect(ended).toMatchObject({ code: Number(!isDone), unnamed: [] });
      expect(ended.error.includes('did not take fluxd (ENOSPC)')).toBe(!isDone);
      expect((await world.type()).code).toBe(0);
      looksInstalled(world);
    });
  },
  20_000,
);

test('what the disk does not give back as it was written is not installed', async () => {
  const world = await installWorld(installer);
  const { code, error } = await world.type({ isSpoilt: true });
  expect(code).toBe(1);
  expect(error).toContain('The disk did not give back what was written to it');
  expect(existsSync(world.places.inForce)).toBe(false);
  expect(readdirSync(world.places.versions)).toEqual([]);
  expect((await world.type()).code).toBe(0);
  looksInstalled(world);
});
