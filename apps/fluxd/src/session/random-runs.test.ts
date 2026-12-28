import { expect, test } from 'vitest';

import { randomRun } from '../../test/random-run.ts';

test.each([1, 2, 3, 4, 5, 6])(
  'whatever happens, no message is lost or read twice: seed %i',
  { timeout: 30_000 },
  async (seed) => {
    const { box, session, sent, read, told, failed, early } = await randomRun(seed, 40);
    expect([...told.read, ...told.unsure].toSorted()).toEqual(sent.toSorted());
    // What an agent read and kept is told as read, and no agent was given it again.
    expect(read.toSorted()).toEqual(told.read.toSorted());
    expect(early()).toBe(0);
    expect(failed()).toBeGreaterThan(0);
    const ends = box.bodies('turn.ended', session).map(({ how }) => how);
    expect(new Set(ends)).toEqual(new Set(['finished', 'cut']));
  },
);
