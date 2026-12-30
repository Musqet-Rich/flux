import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { cardWorld, type CardWorld } from '../../test/card-world.ts';
import { sessionRows } from '../answers/session-rows.ts';

// Orders that the program of an agent answers by itself, without asking a model (6-director, 3.3).

const builder = (): Promise<CardWorld> => cardWorld(({ add }) => add('its lead', 'director'));
const own = { kind: 'turn-ended', how: 'finished', usage: [], isOwnOrder: true } as const;

test('an order that the program answers by itself is not told, and changes nothing', async () => {
  const world = await builder();
  const { box, hand, session } = world;
  await world.begin('one');
  hand.tell({ kind: 'text', text: 'Which one?' });
  world.end();
  const { length } = box.bodies('report', session);
  await world.begin('/cost');
  hand.tell({ kind: 'text', text: 'Nothing so far. Want more?' });
  hand.tell({ ...own, answered: hand.given.slice(-1).map(({ id }) => id) });
  expect(box.bodies('report', session)).toHaveLength(length);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'question', doing: 'none' });
  await world.say('go on');
  await world.begin('/cost');
  hand.tell({ kind: 'text', text: 'Want more?' });
  hand.tell({ ...own, answered: hand.given.slice(-1).map(({ id }) => id) });
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
  expect(box.bodies('report', session)).toHaveLength(length + 1);
});

test('what kept a turn from starting is over once such an order ran', async () => {
  const { box, hand, session, begin } = await builder();
  const body = { run: 'needs_you', why: 'held', doing: 'none' };
  box.store.append([{ kind: 'session.state', session, term: 1, body }]);
  await begin('/cost');
  hand.tell({ ...own, answered: hand.given.map(({ id }) => id) });
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});

test('nor is a steer told that it says too late that it read', async () => {
  const { box, hand, session, begin, steer } = await builder();
  await begin('/cost');
  await steer('/cost');
  const [first, second] = hand.given.map(({ id }) => id);
  hand.tell({ ...own, answered: [String(first)] });
  hand.tell({ kind: 'message', id: String(second), state: 'read' });
  expect(box.bodies('turn.ended', session)).toHaveLength(2);
  expect(box.bodies('report', session)).toEqual([]);
});

test('a turn that only compacted wakes nobody', async () => {
  const world = await builder();
  await world.begin('/compact');
  world.compacted(5000);
  world.hand.tell({ ...own, answered: world.hand.given.map(({ id }) => id) });
  expect(world.box.bodies('report', world.session)).toMatchObject([
    { code: 'compacted', kind: 'progress', needs: 'none' },
  ]);
});

test('what the agent asked stays in its row after such an order, and after a compacting', async () => {
  const world = await builder();
  const { box, hand, session, begin } = world;
  const row = (): SessionRow | undefined => sessionRows(box.store, session)[0];
  const ends = (): void => {
    hand.tell({ ...own, answered: hand.given.slice(-1).map(({ id }) => id) });
  };
  await begin('one');
  hand.tell({ kind: 'text', text: 'Which one?' });
  world.end();
  const report = { reportNeeds: 'manager', reportKind: 'stopped', reportStatus: 'Which one?' };
  expect(row()).toMatchObject(report);
  await begin('/cost');
  hand.tell({ kind: 'text', text: 'Nothing so far.' });
  ends();
  expect(row()).toMatchObject(report);
  await begin('/compact');
  world.compacted(5000);
  ends();
  expect(row()).toMatchObject(report);
  await world.say('go on');
  expect(row()).not.toHaveProperty('reportNeeds');
  // A turn that still runs needs somebody too, if the service does not answer. The report is not on that.
  const turn = { id: 'next', openedBy: 'message', how: null, ended: null };
  const stuck = { run: 'needs_you', why: 'service', doing: 'turn', turn };
  box.store.append([{ kind: 'session.state', session, term: 1, body: stuck }]);
  expect(row()).toMatchObject({ state: { run: 'needs_you', turn } });
  expect(row()).not.toHaveProperty('reportNeeds');
});

test('the question in a row is the one of the agent, whatever the program says after it', async () => {
  const { box, hand, session, begin, end, compacted } = await cardWorld();
  const asks = (): unknown => sessionRows(box.store, session)[0]?.asks;
  const ends = (): void => {
    hand.tell({ ...own, answered: hand.given.slice(-1).map(({ id }) => id) });
  };
  const answers = async (text: string): Promise<void> => {
    await begin('go on');
    hand.tell({ kind: 'answering', model: 'tiny' }, { kind: 'text', text });
    end();
  };
  await answers('Red?');
  await answers('Which one?');
  expect(asks()).toBe('Which one?');
  await begin('/cost');
  hand.tell({ kind: 'text', text: 'Nothing so far. Want more?' });
  ends();
  expect(asks()).toBe('Which one?');
  await begin('/cost');
  hand.tell({ kind: 'text', text: 'Nothing so far.' });
  ends();
  expect(asks()).toBe('Which one?');
  await begin('/compact');
  compacted(5000);
  hand.tell({ kind: 'text', text: 'Compacted. Fine?' });
  ends();
  expect(asks()).toBe('Which one?');
  await answers('This one?');
  expect(asks()).toBe('This one?');
});
