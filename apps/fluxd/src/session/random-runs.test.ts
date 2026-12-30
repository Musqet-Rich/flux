// @full-writes
import { describe, expect, test } from 'vitest';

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

describe('when fluxd is killed and the person presses Stop, too', () => {
  // Of all these runs together, as in a single one each Stop may come between two turns.
  const ends = new Set<string>();

  test.each([1, 2, 3, 4])(
    'no message is lost or read twice: seed %i',
    { timeout: 30_000 },
    async (seed) => {
      const { box, session, sent, read, told } = await randomRun(seed, 40, true);
      expect([...told.read, ...told.unsure].toSorted()).toEqual(sent.toSorted());
      expect(new Set(read).size).toBe(read.length);
      // What was read just before a kill may be told as unsure, but nothing is told as read that was not.
      expect(read).toEqual(expect.arrayContaining([...told.read]));
      expect([...told.read, ...told.unsure]).toEqual(expect.arrayContaining(read));
      for (const { how } of box.bodies('turn.ended', session)) ends.add(how);
    },
  );

  test('and both did happen', () => {
    expect(ends).toEqual(new Set(['finished', 'cut', 'stopped']));
  });
});
