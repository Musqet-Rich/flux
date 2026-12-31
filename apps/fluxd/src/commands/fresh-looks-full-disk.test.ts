// @full-writes
import { expect, test } from 'vitest';

import { freshIn, freshWorld, requestOf } from '../../test/fresh-world.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { seenAs } from '../../test/hand-github.ts';

test('with a full disk nothing is cleared, and GitHub is not asked again at each try', async () => {
  const disk = fullDisk((kinds) => kinds.includes('note'));
  let time = 1000;
  const world = await freshWorld({ around: disk.around, now: () => time });
  const { box, session, works, github, cameOf, knowsAll } = world;
  github.answers = { seen: new Map([[requestOf(7).id, seenAs({ state: 'merged' })]]) };
  works(requestOf(7));
  const id = freshIn(box, session, 'new work', {});
  await box.until(() => box.troubles.length > 0);
  box.sessions.look();
  time += 59_000;
  box.sessions.look();
  expect(knowsAll()).toBe(true);
  expect(github.asked).toHaveLength(1);
  time += 1000;
  disk.full = false;
  box.sessions.look();
  expect(await cameOf(id)).toMatchObject({ answer: { cleared: true } });
  expect(github.asked).toHaveLength(2);
});
