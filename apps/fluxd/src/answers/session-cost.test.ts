import type { Usage } from '@flux/protocol';
import { readFileSync } from 'node:fs';
import { expect, onTestFinished, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import type { Draft } from '../log/log-store.ts';
import { logs } from '../log/test/logs.ts';
import { sessionCost } from './session-cost.ts';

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

// As a single box has it: nobody chose the account, as the box took the one that was signed in.
test.each(['3.0.0-rc.1', '3.0.0-rc.2', '3.0.0-rc.3'])(
  'what sessions have cost in a log of %s is all there',
  (version) => {
    const file = new URL(`../../test/fixtures/log/${version}.jsonl`, import.meta.url);
    const texts = readFileSync(file, 'utf8').trimEnd().split('\n');
    const world = logs.world();
    onTestFinished(world.close);
    const box = (JSON.parse(String(texts[0])) as { log: string }).log.slice(0, 22);
    const isFull = (one: string): boolean => one === box;
    const store = world.open({ box, isFull });
    logs.give(store, ...texts);
    const answers = store
      .values('session.created')
      .map(({ body, session = '' }) => [body.title, sessionCost(store, isFull, { session })]);
    expect(Object.fromEntries(answers)).toEqual({
      'the first job': { parts: [{ dollars: 0.04, unpriced: [] }] },
      'the second job': { parts: [{ dollars: 0.02, unpriced: [] }] },
    });
  },
);

test('a cost below zero takes nothing off the sum, and its price is not known', async () => {
  const { session, append, greeted } = await answersWorld();
  append(
    ended(session, 'a', [{ name: 'large', cost: 2 }]),
    ended(session, 'b', [{ name: 'small', cost: -1.5 }]),
  );
  expect(greeted().parts('session.cost', { session })).toEqual([
    { dollars: 2, unpriced: ['small'] },
  ]);
});

test('costs too high to be added up hide nothing of the rest', async () => {
  const { session, append, greeted } = await answersWorld();
  append(
    ended(session, 'a', [{ name: 'huge', cost: 1e308 }]),
    ended(session, 'b', [{ name: 'huge', cost: 1e308 }]),
    ended(session, 'c', [{ name: 'large', cost: 2 }]),
  );
  expect(greeted().parts('session.cost', { session })).toEqual([
    { dollars: 2, unpriced: ['huge'] },
  ]);
});

test('a turn of a limited member for an account that nobody chose for it leaves the sum a part', () => {
  const world = logs.world();
  onTestFinished(world.close);
  const store = world.open();
  const [a, l] = [logs.writer('a'), logs.writer('limited')];
  const session = logs.session('limited');
  const message = { text: 'hi' };
  logs.give(
    store,
    a.text('setting', { name: `box/${logs.limited}/current`, value: 'chosen' }),
    l.text('session.created', { agent: 'x', title: 't', message }, { session }),
    ...['chosen', 'other'].map((account) => {
      const usage = [{ name: 'large', cost: 3 }];
      const body = { turn: account, how: 'finished', read: [], account, usage };
      return l.text('turn.ended', body, { session, term: 1 });
    }),
  );
  expect(sessionCost(store, (box) => box !== logs.limited, { session })).toEqual({
    parts: [{ dollars: 3, unpriced: [], partial: true }],
  });
});
