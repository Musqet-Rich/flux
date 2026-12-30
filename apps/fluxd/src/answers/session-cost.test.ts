import type { Usage } from '@flux/protocol';
import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import type { Draft } from '../log/log-store.ts';

const ended = (session: string, turn: string, usage?: Usage[]): Draft => ({
  kind: 'turn.ended',
  session,
  term: 1,
  body: { turn, how: 'finished', read: [], usage },
});

test('a session has cost what its turns did, and not what those of another did', async () => {
  const { session, append, greeted, box } = await answersWorld();
  const app = greeted();
  append(
    ended(session, 'a', [
      { name: 'large', cost: 0.5 },
      { name: 'small', cost: 0.25 },
    ]),
    ended(session, 'b', [{ name: 'large', cost: 1, guess: false }]),
    ended(session, 'c', []),
    ended(`${box.id}-other`, 'd', [{ name: 'large', cost: 70 }]),
  );
  expect(app.parts('session.cost', { session })).toEqual([{ dollars: 1.75, unpriced: [] }]);
});

test('a price that is not known or was guessed is said, and not counted', async () => {
  const { session, append, greeted } = await answersWorld();
  const app = greeted();
  expect(app.parts('session.cost', { session })).toEqual([{ dollars: null, unpriced: [] }]);
  const odd = { name: 'odd', input: 5 };
  append(ended(session, 'a', [odd, { name: 'new', cost: 3, guess: true }]));
  expect(app.parts('session.cost', { session })).toEqual([
    { dollars: null, unpriced: ['odd', 'new'] },
  ]);
  append(ended(session, 'b', [odd, { name: 'free', cost: 0 }]));
  expect(app.parts('session.cost', { session })).toEqual([
    { dollars: 0, unpriced: ['odd', 'new'] },
  ]);
});

test('with a turn that never said what it used, the sum is only a part', async () => {
  const { session, append, greeted } = await answersWorld();
  const app = greeted();
  append(ended(session, 'a'));
  expect(app.parts('session.cost', { session })).toEqual([
    { dollars: null, unpriced: [], partial: true },
  ]);
  append(ended(session, 'b', [{ name: 'large', cost: 1.5 }]));
  expect(app.parts('session.cost', { session })).toEqual([
    { dollars: 1.5, unpriced: [], partial: true },
  ]);
});

test('a session that is not here has no cost', async () => {
  const { box, greeted } = await answersWorld();
  expect(greeted().refusal('session.cost', { session: `${box.id}-nobody` })).toBe('not_found');
});
