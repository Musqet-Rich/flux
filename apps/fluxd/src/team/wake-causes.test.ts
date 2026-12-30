import type { Report } from '@flux/protocol';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';

// What wakes a manager, and what only waits until something does (6-director, 3.3).

const second = 1000;

interface World extends WakeWorld {
  readonly lead: string;
  readonly builder: string;
}

const world = async (): Promise<World> => {
  const all = await wakeWorld();
  const lead = all.add('lead', 'director');
  const builder = all.add('builder', lead);
  all.state(lead);
  return { ...all, lead, builder };
};

test.each<[Report['kind'], Report['needs']]>([
  ['done', 'none'],
  ['blocked', 'none'],
  ['question', 'none'],
  ['stopped', 'none'],
  ['progress', 'manager'],
  ['progress', 'operator'],
])('a report of kind %s that needs %s wakes', async (kind, needs) => {
  const { lead, builder, report, pass, asks, wakes } = await world();
  report(builder, 'one', { kind, needs });
  expect(asks(lead)).toMatchObject({ do: 'look' });
  pass(5 * second);
  expect(asks(lead)).toMatchObject({ do: 'wake', holds: { reports: ['one'], orders: [] } });
  expect(wakes(lead)).toContain(`${kind}, needs`);
  pass(3600 * second);
  expect(asks(lead)).toEqual({ do: 'nothing' });
});

test('no wake only to say that all is well', async () => {
  const { lead, builder, report, state, pass, asks } = await world();
  state(builder, { run: 'working', doing: 'turn' });
  report(builder, 'one', { kind: 'progress' });
  report(builder, 'two', { kind: 'progress' });
  pass(3600 * second);
  expect(asks(lead)).toEqual({ do: 'nothing' });
});

test('a "still working" does not hide the question before it', async () => {
  const { lead, builder, report, pass, wakes } = await world();
  report(builder, 'asked', { kind: 'question', needs: 'manager', status: 'which of the two' });
  report(builder, 'goes-on', { kind: 'progress', status: 'still working' });
  pass(5 * second);
  const text = wakes(lead);
  expect(text).toContain('> which of the two');
  expect(text.indexOf('which of the two')).toBeLessThan(text.indexOf('still working'));
});

test('no report of a session that the operator stopped, until they write to it', async () => {
  const { lead, builder, report, stop, ended, write, pass, asks, wakes } = await world();
  report(builder, 'before');
  stop(builder, 'a-turn');
  ended(builder, 'a-turn', 'stopped');
  report(builder, 'of-the-stop', { kind: 'stopped', code: 'stopped', turn: 'a-turn' });
  pass(60 * second);
  expect(asks(lead)).toEqual({ do: 'nothing' });
  write(builder, 'go-on');
  pass(60 * second);
  // The Stop itself never wakes, the one before it does now.
  expect(wakes(lead)).toContain('says before');
});

test('no Stop by this manager itself, and one by the Director', async () => {
  const { lead, builder, add, report, stop, ended, write, pass, asks } = await world();
  const boss = add('boss');
  stop(builder, 'a-turn', lead);
  ended(builder, 'a-turn', 'stopped');
  report(builder, 'own', { kind: 'stopped', code: 'stopped', turn: 'a-turn' });
  pass(60 * second);
  expect(asks(lead)).toEqual({ do: 'nothing' });
  // The operator had stopped an earlier turn, and that is over.
  stop(builder, 'earlier');
  ended(builder, 'earlier', 'stopped');
  write(builder, 'go-on');
  stop(builder, 'another', boss);
  ended(builder, 'another', 'stopped');
  report(builder, 'of-the-boss', { kind: 'stopped', code: 'stopped', turn: 'another' });
  pass(60 * second);
  expect(asks(lead)).toMatchObject({ do: 'wake', holds: { reports: ['of-the-boss', 'own'] } });
});

test('no report of a session that is not its own', async () => {
  const { lead, add, erase, builder, report, pass, asks } = await world();
  report(add('elsewhere', add('other', 'director')), 'one');
  report(add('alone'), 'two');
  report(builder, 'three');
  erase(builder);
  pass(60 * second);
  expect(asks(lead)).toEqual({ do: 'nothing' });
});

test.each<['refused' | 'failed', string, string]>([
  ['refused', 'not_allowed', 'refused, as you may not order that'],
  ['refused', 'expired', 'not done in time'],
  ['failed', 'whatever', 'it failed'],
])('an order that is %s with %s wakes once', async (state, code, words) => {
  const { lead, builder, command, result, pass, asks, wakes } = await world();
  const args = { message: { text: 'secret' }, mode: 'queue' };
  command({ id: 'an-order', to: builder, name: 'session.send', by: `session:${lead}`, args });
  pass(60 * second);
  expect(asks(lead)).toEqual({ do: 'nothing' });
  result('an-order', state, code);
  pass(5 * second);
  const text = wakes(lead);
  expect(text).toBe(
    `These orders of yours came to nothing:\n- Your message to the Builder "builder", id ${builder}, just now: ${words}. Order an-order.`,
  );
  pass(3600 * second);
  expect(asks(lead)).toEqual({ do: 'nothing' });
});

test('an order to open a session that came to nothing says which', async () => {
  const { lead, command, result, pass, wakes } = await world();
  const args = { agent: 'claude', title: 'Fix\nit', message: { text: 'x' }, reportsTo: lead };
  command({ id: 'an-order', to: BOX, name: 'session.open', by: `session:${lead}`, args });
  result('an-order', 'refused', 'team_full');
  pass(5 * second);
  expect(wakes(lead)).toMatch(
    /^These orders .*:\n- To open "Fix\\nit", just now: refused, as as many .*\. Order an-order\.$/u,
  );
});

test('an order that the answer of the tool told of does not wake, nor one that was done', async () => {
  const { lead, builder, command, result, item, pass, asks } = await world();
  const by = `session:${lead}`;
  command({ id: 'told', to: builder, name: 'session.stop', args: { turn: 'x' }, by });
  command({ id: 'did', to: builder, name: 'session.stop', args: { turn: 'y' }, by });
  result('told', 'refused', 'not_possible');
  result('did', 'done');
  item(lead, { id: 'read', what: 'reports_read', reports: [], orders: [{ id: 'told' }] });
  pass(3600 * second);
  expect(asks(lead)).toEqual({ do: 'nothing' });
});

test('an order that is only to be known does not wake, and goes along with what does', async () => {
  const { lead, builder, command, result, report, pass, asks } = await world();
  const args = { message: { text: 'a word' }, mode: 'queue', onlyToKnow: true };
  command({ id: 'known', to: builder, name: 'session.send', by: `session:${lead}`, args });
  result('known', 'refused', 'expired');
  pass(3600 * second);
  expect(asks(lead)).toEqual({ do: 'nothing' });
  report(builder, 'one');
  pass(5 * second);
  expect(asks(lead)).toMatchObject({ holds: { reports: ['one'], orders: ['known'] } });
});
