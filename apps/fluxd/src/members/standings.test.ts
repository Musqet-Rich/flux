import type { KeptMemberRecord, MemberType } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import type { HeardRecord, MemberList, Standings } from './standings.ts';
import { standings } from './standings.ts';

const self = 'self';
const add = (
  id: string,
  through: string,
  more: { type?: MemberType; time?: number; name?: string; heard?: number } = {},
): HeardRecord => {
  const { heard = 1, ...fields } = more;
  const record = { kind: 'add', id, through, key: `key of ${id}`, type: 'full', time: 1 } as const;
  return { text: JSON.stringify([id, through, more]), record: { ...record, ...fields }, heard };
};
const remove = (id: string): HeardRecord => ({
  text: `remove ${id}`,
  record: { kind: 'remove', id },
  heard: 1,
});
const odd: KeptMemberRecord = { text: 'odd', record: { kind: 'unknown' } };

const judge = (records: readonly HeardRecord[], claims: MemberList['claims'] = []): Standings =>
  standings(self, { records, claims });

test('a member is served, and somebody without a record is a stranger', () => {
  const who = judge([add(self, self), add('a', self), { ...odd, heard: 1 }]);
  expect(['self', 'a', 'odd', 'b'].map((id) => who.of(id))).toEqual([
    'served',
    'served',
    'stranger',
    'stranger',
  ]);
});

test('a remove wins over every add, in any order', () => {
  const [first, second, out] = [add('a', self), add('a', 'b', { time: 9 }), remove('a')];
  for (const order of [
    [first, second, out],
    [first, out, second],
    [out, first, second],
  ]) {
    expect(judge(order).of('a')).toBe('removed');
  }
  expect(judge([out]).of('a')).toBe('removed');
});

test('whoever is named and not removed is in dispute, with who named it', () => {
  const claims = [
    { by: 'u', of: 'a' },
    { by: 't', of: 'a' },
    { by: 't', of: 'x' },
  ];
  const who = judge([add('a', self), add('b', self)], claims);
  expect(who.of('a')).toBe('dispute');
  expect(who.members.map(({ namedBy }) => namedBy)).toEqual([['t', 'u'], []]);
  expect(who.of('b')).toBe('served');
  expect(who.of('x')).toBe('stranger');
  expect(judge([add('a', self), remove('a')], claims).of('a')).toBe('removed');
});

test('one added only through removed members waits for an answer, and an add of another is one', () => {
  const list = [add('t', self), add('u', self), add('a', 't'), add('a', 'u'), remove('t')];
  expect(judge(list).of('a')).toBe('served');
  expect(judge([...list, remove('u')]).of('a')).toBe('unanswered');
  expect(judge([...list, remove('u'), add('a', self)]).of('a')).toBe('served');
});

test('who was approved at this box stays so if somebody removes the box', () => {
  const who = judge([add(self, self), add('a', self), remove(self)]);
  expect(who.of(self)).toBe('removed');
  expect(who.of('a')).toBe('served');
});

test('the type stored first is the one it has', () => {
  const adds = [add('a', self, { type: 'app' }), add('a', 'b'), add('a', 'c', { type: 'limited' })];
  expect(judge(adds).members[0]?.type).toBe('app');
});

test('a full box is or was one, also when it is refused', () => {
  const list = [add('a', 't'), add('b', self, { type: 'limited' }), add('t', self), remove('t')];
  const who = judge(list, [{ by: 'b', of: 'a' }]);
  expect(['a', 't', 'b', 'x'].map((id) => who.isFull(id))).toEqual([true, true, false, false]);
});

test('the newest name shows, and of two with one time the same in any order', () => {
  const named = (time: number, name: string): HeardRecord => add('a', self, { time, name });
  const nameOf = (records: readonly HeardRecord[]): unknown => judge(records).members[0]?.name;
  const adds = [named(1, 'z'), named(5, 'b'), named(5, 'c'), add('a', 'b', { time: 9 })];
  expect(nameOf(adds)).toBe('c');
  expect(nameOf(adds.toReversed())).toBe('c');
  expect(judge([add('a', self)]).members[0]).not.toHaveProperty('name');
});

test('first heard of is the first add, whatever comes later or the clock says then', () => {
  const list = [remove('b'), add('a', self, { heard: 50 }), add('a', 'b', { heard: 20, time: 0 })];
  expect(judge(list).members[0]?.heard).toBe(50);
});

test('who named a member is looked up only when somebody asks', () => {
  const asked = vi.fn<() => string>(() => 'b');
  const claim = Object.defineProperty({ by: '', of: 'a' }, 'by', { get: asked });
  const [member] = judge([add('a', self)], [claim]).members;
  expect(asked).not.toHaveBeenCalled();
  expect(member?.standing).toBe('dispute');
  expect(member?.namedBy).toEqual(['b']);
});
