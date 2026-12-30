import type { CommandName } from '@flux/protocol';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { person } from '../../test/people.ts';
import { type TeamWorld, teamWorld } from '../../test/team-world.ts';
import type { CommandEntry } from '../commands/command-entry.ts';
import { mayManage } from './may-manage.ts';

type World = TeamWorld & Record<'boss' | 'lead' | 'builder' | 'other' | 'its' | 'free', string>;

const aTeam = async (): Promise<World> => {
  const world = await teamWorld();
  const { add, direct } = world;
  const boss = add('boss');
  direct(boss);
  const [lead, other] = [add('lead', 'director'), add('other', 'director')];
  const [builder, its] = [add('builder', lead), add('its', other)];
  return { ...world, boss, lead, other, builder, its, free: add('free') };
};

// As the box writes it that took it from this session.
const asked = (
  by: string,
  name: CommandName | 'box.explode',
  to: string,
  more: { term?: number | null; box?: string } = {},
): CommandEntry => {
  const { term = 1, box = BOX } = more;
  const body = { id: 'c', to, name, args: {}, by: `session:${by}`, term, until: 5 };
  return { kind: 'command', log: `${box}.run`, body } as unknown as CommandEntry;
};

const everybody = ['boss', 'lead', 'other', 'builder', 'its', 'free'] as const;

// Whom each role may have do something.
test.each([
  ['boss', ['lead', 'other', 'builder', 'its']],
  ['lead', ['builder']],
  ['other', ['its']],
  ['builder', []],
  ['free', []],
] as const)('%s has those under it do something, and nobody else', async (by, may) => {
  const world = await aTeam();
  for (const name of ['session.send', 'session.stop', 'session.model'] as const) {
    const can = everybody.filter(
      (to) => mayManage(world.log, asked(world[by], name, world[to])) === 'yes',
    );
    expect([name, can]).toEqual([name, may]);
  }
});

const forNobody = [
  'session.continue',
  'session.compact',
  'queue.edit',
  'queue.remove',
  'queue.now',
  'task.stop',
  'worktree.remove',
  'box.update',
  'box.explode',
] as const;

// Every right against every role: what a manager may have done to one under it.
test.each([
  ['boss', 'lead', 'yes', 'unsupported'],
  ['lead', 'builder', 'yes', 'unsupported'],
  ['builder', 'lead', 'not_allowed', 'not_allowed'],
  ['free', 'builder', 'not_allowed', 'not_allowed'],
] as const)('what %s may have done to %s', async (by, to, order, notYet) => {
  const world = await aTeam();
  const verdict = (name: Parameters<typeof asked>[1]): string =>
    mayManage(world.log, asked(world[by], name, world[to]));
  const orders = [
    'session.open',
    'session.send',
    'session.stop',
    'session.model',
    'cancel',
  ] as const;
  expect(orders.map((name) => verdict(name))).toEqual(orders.map(() => order));
  expect(verdict('session.clear')).toBe(notYet);
  expect(forNobody.map((name) => verdict(name))).toEqual(forNobody.map(() => 'not_allowed'));
});

test('a Director that was replaced after it wrote an order gets nothing more done', async () => {
  const { log, boss, free, lead, direct } = await aTeam();
  const order = asked(boss, 'session.send', lead);
  expect(mayManage(log, order)).toBe('yes');
  direct(free);
  expect(mayManage(log, order)).toBe('not_allowed');
  expect(mayManage(log, asked(free, 'session.send', lead))).toBe('yes');
});

test('an order counts only if the owner of the sender wrote it, for as long as it is that', async () => {
  const { log, lead, builder } = await aTeam();
  const { id: elsewhere } = await person();
  const verdict = (more: Parameters<typeof asked>[3]): string =>
    mayManage(log, asked(lead, 'session.send', builder, more));
  expect(verdict({ box: elsewhere })).toBe('not_allowed');
  expect(verdict({ term: 2 })).toBe('not_allowed');
  expect(verdict({ term: null })).toBe('not_allowed');
});

test('a manager that is deleted or that nobody knows gives no orders', async () => {
  const { log, lead, builder, erase } = await aTeam();
  expect(mayManage(log, asked(`${lead}-x`, 'session.send', builder))).toBe('not_allowed');
  erase(lead);
  expect(mayManage(log, asked(lead, 'session.send', builder))).toBe('not_allowed');
});
