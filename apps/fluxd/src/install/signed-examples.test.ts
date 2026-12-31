import { beforeAll, expect, test } from 'vitest';

import examples from '../../test/fixtures/release/examples.json' with { type: 'json' };
import reserved from '../../test/fixtures/release/reserved-names.json' with { type: 'json' };
import { bundled } from '../../test/install-script.ts';
import { installWorld, version } from '../../test/install-world.ts';
import { offered, shouldBe } from '../../test/offered-example.ts';
import { inBatches } from '../repos/in-batches.ts';

// The script is held to the same signed releases, good and bad, as an update.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

// A few in each test, as each starts a shell and two programs.
const atOnce = 8;
const parts = [examples, reserved].flatMap(({ key, examples: all }) =>
  Array.from({ length: Math.ceil(all.length / atOnce) }, (_, at) => ({
    key,
    first: all[at * atOnce]?.name ?? '',
    part: all.slice(at * atOnce, (at + 1) * atOnce),
  })),
);

test.each(parts)('of the signed examples from "$first" on none is installed', async (all) => {
  const world = await installWorld(installer);
  const read = await inBatches(all.part, 4, async (example) => ({
    name: example.name,
    says: await offered(world, example, all.key),
  }));
  expect(world.made()).toEqual([]);
  expect(world.left()).toEqual([]);
  expect(read).toEqual(all.part.map((one) => ({ name: one.name, says: shouldBe(one) })));
});
