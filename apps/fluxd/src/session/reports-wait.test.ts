import type { Report } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type CardWorld, cardWorld } from '../../test/card-world.ts';
import { letKnow } from '../../test/let-know.ts';

// A manager hears in the operator's turn that reports wait, and is not given them there (6-director, 3.3).

interface World extends CardWorld {
  // A Builder of it writes these.
  readonly reports: (...ids: readonly string[]) => void;
  // Flux puts this into its queue, with these reports.
  readonly wake: (mode: 'steer' | 'queue', status: 'waiting' | 'given', id: string) => void;
}

// A Lead that has had its first turn, and with it the card.
const world = async (): Promise<World> => {
  const its = await cardWorld(() => 'director');
  const { box, session, add, say } = its;
  const builder = add('its builder', session);
  await say('begin');
  return {
    ...its,
    reports: (...ids) => {
      const bodies = ids.map((id): Report => ({ id, kind: 'done', needs: 'none', status: 'x' }));
      box.store.append(
        bodies.map((body) => ({ kind: 'report', session: builder, term: 1, body }) as const),
      );
    },
    wake: (mode, status, id) => {
      const item = { from: 'flux', what: 'wake', mode, status, reports: [{ id }] } as const;
      const body = { id: `wake-${id}`, ...item, message: { text: 'reports' } };
      box.store.append([{ kind: 'queue', session, term: 1, body }]);
    },
  };
};
const from = '[From the operator]';
const line = (words: string): string =>
  `${from}\n\n${words}, see \`flux_read\`.\n\nThe message for you now:\n\n`;

test('it says how many, again in each turn, until they are given', async () => {
  const { reports, say, wake } = await world();
  expect(await say('hello')).toBe(`${from}\n\nhello`);
  reports('1');
  expect(await say('hello')).toBe(`${line('1 report waits')}hello`);
  reports('2', '3');
  expect(await say('hello')).toBe(`${line('3 reports wait')}hello`);
  // Being told of them is not being given them.
  expect(await say('hello')).toBe(`${line('3 reports wait')}hello`);
  wake('queue', 'given', '2');
  expect(await say('hello')).toBe(`${line('2 reports wait')}hello`);
});

test('no order has it, nor a command of the operator, nor a steer', async () => {
  const { reports, add, direct, say, begin, steer } = await world();
  const boss = add('boss');
  direct(boss);
  reports('1');
  expect(await say('do it', boss)).not.toContain('see `flux_read`');
  expect(await say('/cost')).toBe('/cost');
  await begin('go');
  expect(await steer('and this')).toBe(`${from}\n\nand this`);
});

test('nothing of them where they are given in the same turn', async () => {
  const { box, session, hand, reports, wake } = await world();
  reports('1', '2');
  wake('steer', 'waiting', '1');
  box.send(session, 'hello');
  await hand.gave(3);
  expect(hand.given.slice(1).map(({ text }) => text)).toEqual([
    `${from}\n\nhello`,
    '[From Flux]\n\nreports',
  ]);
});

test('those that wait for a turn of their own are still told of', async () => {
  const { begin, reports, wake } = await world();
  reports('1', '2');
  wake('queue', 'waiting', '1');
  expect(await begin('hello')).toBe(`${line('2 reports wait')}hello`);
});

test('a session that leads nobody hears nothing', async () => {
  const { box, session, add, say } = await cardWorld(({ add: more }) => more('lead', 'director'));
  const body: Report = { id: '1', kind: 'done', needs: 'none', status: 'x' };
  await say('begin');
  box.store.append([{ kind: 'report', session: add('under', session), term: 1, body }]);
  expect(await say('hello')).toBe(`${from}\n\nhello`);
});

test('an order that is only to be known stands in front of it, with a line of its own', async () => {
  const { box, session, add, direct, reports, say } = await world();
  const boss = add('boss');
  direct(boss);
  await say('your role');
  letKnow(box, session, 'Note.', { by: boss });
  reports('1');
  expect(await say('hello')).toBe(
    `[From the Director, "boss", only for you to know]\n\nNote.\n\n${line('1 report waits')}hello`,
  );
});
