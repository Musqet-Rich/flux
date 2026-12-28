import type { MemberType } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { BroughtRecord } from './one-type.ts';
import { oneType } from './one-type.ts';
import type { ReadMemberRecord } from './read-record.ts';

const add = (id: string, type: MemberType, laterType?: string): ReadMemberRecord => ({
  text: `${id} ${laterType ?? type}`,
  record: { kind: 'add', id, type, key: id, time: 1, through: 'B' },
  ...(laterType === undefined ? {} : { laterType }),
});
const later = (id: string, type: string): ReadMemberRecord => add(id, 'limited', type);
const remove: ReadMemberRecord = { text: 'remove A', record: { kind: 'remove', id: 'A' } };
const by = (from: string, ...records: readonly ReadMemberRecord[]): BroughtRecord[] =>
  records.map((one) => ({ from, one }));
const texts = (
  known: readonly ReadMemberRecord[],
  brought: readonly BroughtRecord[],
): readonly string[] => oneType(known, brought).records.map(({ text }) => text);

test('the type that was stored first stays, and whoever brings another is named', () => {
  const known = [add('A', 'full'), add('L', 'limited')];
  const result = oneType(known, [
    ...by('T', add('A', 'limited'), add('L', 'full'), remove),
    ...by('C', add('A', 'full')),
  ]);
  expect(result.records.map(({ text }) => text)).toEqual(['remove A', 'A full']);
  expect(result.ignored).toEqual([
    { from: 'T', id: 'A' },
    { from: 'T', id: 'L' },
  ]);
});

test('of two that are stored the first counts', () => {
  const known = [add('A', 'full'), add('A', 'limited')];
  expect(texts(known, by('T', add('A', 'limited'), add('A', 'full')))).toEqual(['A full']);
});

test.each([
  [add('A', 'full'), add('A', 'limited'), 'A limited'],
  [add('A', 'app'), add('A', 'limited'), 'A limited'],
  [add('A', 'full'), add('A', 'app'), 'A app'],
  [add('A', 'full'), later('A', 'later'), 'A later'],
  [add('A', 'app'), later('A', 'later'), 'A later'],
  [add('A', 'limited'), later('A', 'a-later'), 'A limited'],
  [later('A', 'x-later'), later('A', 'y-later'), 'A x-later'],
])('of two that come together the less powerful counts, in any order (%#)', (one, other, least) => {
  expect(texts([], by('T', one, other))).toEqual([least]);
  expect(texts([], by('T', other, one))).toEqual([least]);
  expect(texts([], [...by('T', one), ...by('C', other)])).toEqual([least]);
});

test('two types of a later version are two, though both count as Limited', () => {
  const known = [later('A', 'helper')];
  const brought = by('T', add('A', 'limited'), later('A', 'other'), later('A', 'helper'));
  expect(texts(known, brought)).toEqual(['A helper']);
});
