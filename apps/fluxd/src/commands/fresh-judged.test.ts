import { expect, test } from 'vitest';

import { removalWorld } from '../../test/removal-world.ts';
import { freshCommand } from './fresh-command.ts';
import { freshLooks } from './fresh-looks.ts';
import type { Outcome } from './outcome.ts';

// What an order to a session that rests comes to, once git and GitHub said that nothing would be lost.
const judged = async (
  agent: { runner?: { isResting: () => boolean } },
  by = 'session:lead',
): Promise<Outcome> => {
  const { parts, session, folder, change } = await removalWorld();
  change({ turn: { id: 'turn', openedBy: 'message', how: 'finished' } });
  return freshCommand(
    parts,
    { id: 'order', to: session, by },
    { message: { text: 'new work' }, mode: 'queue', fresh: true, sentTo: 3 },
    { runner: agent.runner, looks: { of: () => ({ folder, requests: [], why: undefined }) } },
  );
};
const resting = { runner: { isResting: () => true } };

test('while its runner is still at something that the log does not say, it is at work', async () => {
  expect(await judged({ runner: { isResting: () => false } })).toEqual({ refused: 'in_turn' });
});

test('without an agent on this box it is not possible', async () => {
  expect(await judged({})).toEqual({ refused: 'not_possible' });
});

// As a steer, so that one which comes right behind it is not read before it.
test('an order says to how many it went, and a message of the operator does not', async () => {
  const last = { kind: 'queue', body: { from: 'session:lead', sentTo: 3, mode: 'steer' } };
  expect(await judged(resting)).toMatchObject({ entries: [{}, {}, last] });
  const own = await judged(resting, 'device:one');
  expect(own).toMatchObject({ entries: [{}, {}, { body: { from: 'operator' } }] });
  expect(JSON.stringify(own)).not.toContain('sentTo');
});

test('a look that takes more than a minute is not begun again', async () => {
  const { parts, session, answerClean, askedClean } = await removalWorld();
  const git = Promise.withResolvers<boolean>();
  answerClean(() => git.promise);
  let time = 1000;
  const over = Promise.withResolvers<boolean>();
  const looks = freshLooks({ ...parts, now: () => time }, () => {
    over.resolve(true);
  });
  expect(looks.of('order', session)).toBeUndefined();
  time += 61_000;
  expect(looks.of('order', session)).toBeUndefined();
  git.resolve(true);
  await over.promise;
  expect(looks.of('order', session)).toMatchObject({ why: undefined });
  expect(askedClean).toHaveLength(1);
});
