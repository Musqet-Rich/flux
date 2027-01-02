import type { QueueItem } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';

// A manager hears once of the sessions under it that are at rest (6-director, 3.3).

const minute = 60_000;

interface World extends WakeWorld {
  readonly boss: string;
  readonly lead: string;
  readonly builder: string;
}

// One question of the Builder was given and has no answer, and all are at rest since then.
const world = async (): Promise<World> => {
  const all = await wakeWorld();
  const boss = all.add('boss');
  all.direct(boss);
  const lead = all.add('lead', 'director');
  const builder = all.add('builder', lead);
  for (const one of [boss, lead, builder]) all.state(one);
  all.report(builder, 'asked', { kind: 'question', needs: 'manager' });
  all.item(lead, { id: 'given', what: 'wake', reports: [{ id: 'asked' }] });
  return { ...all, boss, lead, builder };
};
const nothing = { do: 'nothing' };
const waits = (builder: string): string =>
  `Still waiting for your answer:\n- Builder "builder", id ${builder}, report asked`;

test('once for a question without an answer, 30 minutes after', async () => {
  const { lead, builder, pass, now, asks, wakes, write } = await world();
  expect(asks(lead)).toEqual({ do: 'look', at: now() + 30 * minute });
  pass(30 * minute);
  expect(wakes(lead)).toBe(waits(builder));
  pass(600 * minute);
  expect(asks(lead)).toEqual(nothing);
  // Something else opens a turn of it, and it still does not answer.
  write(lead, 'by-the-operator');
  pass(30 * minute);
  expect(wakes(lead)).toBe(waits(builder));
});

test('not once it has its answer, or once it answers a second one', async () => {
  const { lead, builder, write, report, item, pass, asks } = await world();
  write(builder, 'the-answer', lead);
  pass(60 * minute);
  expect(asks(lead)).toEqual(nothing);
  report(builder, 'again', { kind: 'blocked' });
  item(lead, { id: 'another', what: 'wake', reports: [{ id: 'again' }] });
  pass(60 * minute);
  expect(asks(lead)).toMatchObject({ holds: { text: expect.stringContaining('report again') } });
});

test('a message that is only to be known is no answer', async () => {
  const { lead, builder, item, pass, wakes } = await world();
  item(builder, { id: 'known', from: `session:${lead}`, onlyToKnow: true });
  pass(60 * minute);
  expect(wakes(lead)).toBe(waits(builder));
});

test('all in one, also one whose report was not given', async () => {
  const { lead, builder, add, state, report, pass, asks, wakes } = await world();
  const quiet = add('quiet', lead);
  state(quiet);
  report(quiet, 'only-informs', { kind: 'progress' });
  // Of this one there is nothing to tell.
  state(add('silent', lead));
  pass(30 * minute);
  expect(asks(lead)).toMatchObject({ holds: { reports: ['only-informs'] } });
  const [first, second, third] = wakes(lead).split('\n\n');
  expect(first).toBe(waits(builder));
  expect(second).toBe(`At rest, nothing asked:\n- Builder "quiet", id ${quiet}`);
  expect(third).toMatch(/^Report only-informs, 30 min ago/u);
  pass(600 * minute);
  expect(asks(lead)).toEqual(nothing);
});

test.each<[string, (world: World) => void]>([
  [
    'while the manager waits for the operator',
    ({ state, lead }) => {
      state(lead, { run: 'needs_you', why: 'question' });
    },
  ],
  [
    'for one that the operator stopped',
    ({ stop, ended, builder }) => {
      stop(builder, 'a-turn');
      ended(builder, 'a-turn', 'stopped');
    },
  ],
  [
    'for one that works',
    ({ state, builder }) => {
      state(builder, { run: 'working', doing: 'turn' });
    },
  ],
  [
    'for one that is settled',
    ({ settle, builder }) => {
      settle(builder);
    },
  ],
])('not %s', async (_, happens) => {
  const all = await world();
  happens(all);
  all.pass(600 * minute);
  expect(all.asks(all.lead)).toEqual(nothing);
});

test('one that has a member that is not at rest is not at rest', async () => {
  const { boss, lead, builder, state, report, item, pass, asks } = await world();
  report(lead, 'of-the-lead', { kind: 'question' });
  item(boss, { id: 'first', what: 'wake', reports: [{ id: 'of-the-lead' }] });
  state(builder, { run: 'working', doing: 'turn' });
  pass(60 * minute);
  expect(asks(boss)).toEqual(nothing);
  state(builder);
  pass(20 * minute);
  expect(asks(boss)).toMatchObject({ do: 'look' });
  pass(10 * minute);
  expect(asks(boss)).toMatchObject({ do: 'wake' });
});

// Each of these rides along with a wake about the rest, and is no cause itself.
test('one that only told of the rest is not followed by another, whatever rode along', async () => {
  const { lead, add, state, report, stop, ended, command, result, builder, pass, asks, wakes } =
    await world();
  const stopped = add('stopped', lead);
  state(stopped);
  report(stopped, 'was-done');
  stop(stopped, 'a-turn');
  ended(stopped, 'a-turn', 'stopped');
  const args = { message: { text: 'x' }, mode: 'queue', onlyToKnow: true };
  command({ id: 'known', to: builder, name: 'session.send', by: `session:${lead}`, args });
  result('known', 'refused', 'expired');
  pass(30 * minute);
  expect(asks(lead)).toMatchObject({ holds: { reports: ['was-done'], orders: ['known'] } });
  expect(wakes(lead)).toContain(waits(builder));
  pass(600 * minute);
  expect(asks(lead)).toEqual(nothing);
});

test('a wake that had a cause is followed by one, also if its session is stopped since', async () => {
  const { lead, add, report, stop, ended, builder, pass, wakes } = await world();
  const another = add('another', lead);
  report(another, 'cause');
  pass(3 * minute);
  expect(wakes(lead)).toContain('Report cause');
  stop(another, 'a-turn');
  ended(another, 'a-turn', 'stopped');
  pass(30 * minute);
  expect(wakes(lead)).toBe(waits(builder));
});

test.each<[string, Partial<QueueItem>]>([
  ['the reports that it read itself', { what: 'reports_read' }],
  ['going on with its own work', { what: 'carry_on' }],
  ['word of an update', { what: 'update', mode: 'steer' }],
  ['something that is only to be known', { from: 'operator', onlyToKnow: true }],
])('not again after %s', async (_, item) => {
  const { lead, builder, pass, item: given, asks, wakes } = await world();
  pass(30 * minute);
  expect(wakes(lead)).toBe(waits(builder));
  given(lead, { id: 'more', ...item });
  pass(600 * minute);
  expect(asks(lead)).toEqual(nothing);
});

test('one that has not rested for so long is not named yet', async () => {
  const { lead, builder, add, state, report, pass, wakes } = await world();
  const later = add('later', lead);
  report(later, 'only-informs', { kind: 'progress' });
  pass(20 * minute);
  state(later);
  pass(10 * minute);
  const text = wakes(lead);
  expect(text).toContain(waits(builder));
  expect(text).not.toContain('nothing asked');
});

test('a manager that asked the operator something, and went on since, hears of it again', async () => {
  const { log, lead, builder, state, pass, asks, wakes } = await world();
  state(lead, { run: 'needs_you', why: 'question' });
  pass(60 * minute);
  expect(asks(lead)).toEqual(nothing);
  // The reason still stands there, as nobody took it away.
  state(lead);
  expect(log.values('session.state', lead)[0]?.body.why).toBe('question');
  expect(wakes(lead)).toBe(waits(builder));
});
