import assert from 'node:assert/strict';
import { appendFile, writeFile } from 'node:fs/promises';
import { test } from 'node:test';

import { atRest } from './test/beside/at-rest.ts';
import { changedBy } from './test/beside/changed-by.ts';
import { planted } from './test/beside/planted.ts';

// A program that has just answered may still write something. The comparison waits for that, and only
// for that. Neither V2 nor V3 runs here.

await test(
  'what it still does itself is not counted, and an act is',
  { timeout: 60_000 },
  async (t) => {
    const { place, at } = await planted(t);
    const index = at('home/.flux/search.db-wal');
    await writeFile(index, 'one');
    // As fluxd has its index follow a moment after it has answered: it is written between two looks.
    let looks = 0;
    const sessions = async (): Promise<string[]> => {
      looks += 1;
      if (looks <= 3) await appendFile(index, 'its own');
      return [];
    };
    const act = changedBy(() => ({ ...place, asks: { sessions } }));
    assert.deepEqual(await act(() => Promise.resolve()), []);
    // Three that find something else, and six that do not.
    assert.ok(looks >= 9);
    assert.deepEqual(await act(() => appendFile(index, 'of the other')), [
      'changed: file home/.flux/search.db-wal',
    ]);
  },
);

await test('what never comes to rest is an error of its own', { timeout: 20_000 }, async (t) => {
  const { place } = await planted(t);
  let looks = 0;
  const sessions = (): Promise<number> => Promise.resolve((looks += 1));
  await assert.rejects(
    atRest(() => ({ ...place, asks: { sessions } }), 8),
    /^TypeError: it does not come to rest by itself: changed: answer sessions$/u,
  );
});
