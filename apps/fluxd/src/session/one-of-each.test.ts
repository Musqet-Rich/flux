// @full-writes
import { expect, test } from 'vitest';

import { killedSession, type When } from '../../test/killed-session.ts';
import { oneOfEach } from '../../test/one-of-each.ts';
import { tempFolder } from '../../test/temp-folder.ts';

// All that can wait, waiting at once: whatever happens to the session, each is given once, and in the one
// order (6-director, 3.3). The steer of a manager goes into the first turn there is.

const { killed, again } = killedSession;
const after = ['an-order', 'not-known', 'a-wake'];
const compacted = ['carry-on', 'a-steer', 'of-the-operator', ...after];
// The work that was cut is not told to an agent that knows nothing of it any more.
const cleared = ['of-the-operator', 'a-steer', ...after];

test.each<[string, number, When, readonly string[]]>([
  // The command alone, its result, and each write until the third message is read.
  ['compact', 7, 'before', compacted],
  ...[7, 8, 9, 10, 11, 12, 13].map((write): [string, number, When, readonly string[]] => [
    'compact',
    write,
    'after',
    compacted,
  ]),
  // The same. What is held is let go of after the result.
  ['clear', 7, 'before', cleared],
  ...[7, 8, 9, 10, 11, 13].map((write): [string, number, When, readonly string[]] => [
    'clear',
    write,
    'after',
    cleared,
  ]),
])(
  '%s with one of each waiting, killed at write %i, %s it',
  async (what, write, when, order) => {
    const folder = await tempFolder();
    await killed(folder, write, when, [what]);
    const { box, agent, session } = await again(folder, 'more');
    expect(oneOfEach.readIn(agent.read())).toEqual(order);
    const read = box.bodies('turn.ended', session).flatMap((turn) => turn.read);
    expect(new Set(read).size).toBe(read.length);
  },
  20_000,
);
