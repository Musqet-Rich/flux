// @full-writes
import { beforeAll, expect, test } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { installWorld, version } from '../../test/install-world.ts';
import { inBatches } from '../repos/in-batches.ts';

// A pipe can end anywhere, and a shell runs what it has got.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const cuts = (length: number): number[] => [
  ...Array.from({ length: 24 }, (_, at) => Math.floor((length * at) / 24)),
  // Closer to the end, and each of the last 40. Without the end of its last line it is still whole.
  ...Array.from({ length: 58 }, (_, at) => length - 330 + at * 5),
  ...Array.from({ length: 39 }, (_, at) => length - 40 + at),
];

test.each([0, 1, 2, 3])('cut off anywhere, the script does nothing (%i of 4)', async (part) => {
  const world = await installWorld(installer);
  const some = cuts(world.script().length).filter((_, at) => at % 4 === part);
  await inBatches(some, 4, async (bytes) => {
    const { out } = await world.type({ bytes });
    expect({ bytes, out }).toEqual({ bytes, out: '' });
  });
  expect(world.github.asked).toEqual([]);
  expect(world.made()).toEqual([]);
  expect(world.left()).toEqual([]);
});
