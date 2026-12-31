import assert from 'node:assert/strict';
import { test } from 'node:test';

import { OtherError, threeTries } from './test/beside/three-tries.ts';

// How V2 is loaded for `beside-v2.test.ts`: not one failed answer decides, but three, and what is another
// one than the test knows is not asked for again. Nothing is loaded here.

const failing = (errors: readonly Error[]): { act: () => Promise<string>; asked: () => number } => {
  let asked = 0;
  return {
    asked: () => asked,
    act: () => {
      const error = errors[asked];
      asked += 1;
      return error ? Promise.reject(error) : Promise.resolve('loaded');
    },
  };
};

const busy = new TypeError('busy');
const soon = (): { end: number; pause: number } => ({ end: performance.now() + 60_000, pause: 1 });

await test('two answers that fail are no reason to give up, and a third one is', async () => {
  const twice = failing([busy, busy]);
  assert.equal(await threeTries(soon(), twice.act), 'loaded');
  const always = failing([busy, busy, busy]);
  await assert.rejects(threeTries(soon(), always.act), busy);
  assert.equal(always.asked(), 3);
});

await test('another one than the test knows is not asked for again', async () => {
  const other = new OtherError('another one');
  const first = failing([other]);
  await assert.rejects(threeTries(soon(), first.act), other);
  assert.equal(first.asked(), 1);
});

await test('no try goes on beyond the end of all', async () => {
  const late = failing([busy]);
  const limits: number[] = [];
  const act = (limit: number): Promise<string> => {
    limits.push(limit);
    return late.act();
  };
  // The pause would end after it.
  await assert.rejects(threeTries({ end: performance.now() + 500, pause: 600 }, act), busy);
  assert.equal(late.asked(), 1);
  assert.ok((limits[0] ?? 0) <= 500, String(limits[0]));
});
