import { expect, test } from 'vitest';

import { collectGarbage } from '../../../fluxd/test/collect-garbage.ts';
import type { Download } from '../../src/files/downloads.ts';
import { Downloads } from '../../src/files/downloads.ts';
import { reached } from '../reached.ts';
import { bytesOfLength, HandBoxFile } from '../hand-box-file.ts';
import { HandKeep } from '../hand-keep.ts';

const isOver = (all: ReadonlyMap<string, Download>): boolean =>
  [...all.values()].some(({ state }) => state === 'done');

// Here and not beside `downloads.ts`, as only Node can be told to forget what nobody needs.
test('no more than a few parts of a file are in memory while it comes', async () => {
  const count = 30;
  const file = new HandBoxFile(bytesOfLength(20_000 * count));
  file.part = 20_000;
  file.delay = 0;
  const parts: WeakRef<Uint8Array>[] = [];
  const left: number[] = [];
  const downloads = new Downloads({
    read: () => file.read,
    // A disk: it keeps nothing of a part in memory.
    hold: () =>
      Promise.resolve({
        add: async (part) => {
          parts.push(new WeakRef(part));
          await collectGarbage();
          left.push(parts.filter((one) => one.deref() !== undefined).length);
        },
        whole: () => Promise.resolve(new Blob()),
        drop: () => Promise.resolve(),
      }),
    keep: new HandKeep().keep,
  });
  downloads.start({ box: 'box-1', path: 'film.mov', name: 'film.mov' });
  await reached(downloads, isOver);
  expect(left).toHaveLength(count);
  expect(Math.max(...left)).toBeLessThan(6);
});
