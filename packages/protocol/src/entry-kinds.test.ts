import { expect, expectTypeOf, test } from 'vitest';

import type { Entry } from './entry.ts';
import { entry } from './entry.ts';
import type { EntryBodies, EntryKind, KnownEntry } from './entry-kinds.ts';
import { entryKinds } from './entry-kinds.ts';
import golden from './golden/entry-kinds.json' with { type: 'json' };
import type { SettingValues } from './setting-values.ts';

const read = (text: string): Entry => {
  const result = entry.read(text);
  expect(result).toMatchObject({ ok: true, value: { type: 'entry' } });
  return (result as { value: Entry }).value;
};

test.each(golden.values)('a value: $name', ({ text, key }) => {
  const one = read(text);
  expect(entryKinds.understands(one)).toBe(true);
  expect(entryKinds.valueKey(one as KnownEntry)).toBe(key);
});

test.each(golden.others)('no value: $name', ({ text }) => {
  const one = read(text);
  expect(entryKinds.understands(one)).toBe(true);
  expect(entryKinds.valueKey(one as KnownEntry)).toBeUndefined();
});

test.each(golden.notUnderstood)('kept without effect: $name', ({ text }) => {
  const one = read(text);
  expect(entryKinds.understands(one)).toBe(false);
  expect(one.text).toBe(text);
});

const naming = [
  ['setting', 'name'],
  ['queue', 'id'],
  ['choices', 'turn'],
  ['msg.file', 'id'],
  ['account.state', 'account'],
];
const named = (kind: string, name: string, value: string): KnownEntry =>
  read(
    `{"log":"${'b'.repeat(22)}.x","seq":1,"stamp":1,"time":1,"kind":"${kind}","body":{"${name}":${value}}}`,
  ) as KnownEntry;

// It is asked for before anyone knows whether the entry makes sense, and a member that means harm
// may have written it.
test.each(naming)('what says which %s it is must be text or a number', (kind, name) => {
  const odd = ['{"toString":1,"valueOf":1}', '{}', '["a"]', 'true', 'null'];
  const keys = odd.map((value) => entryKinds.valueKey(named(kind, name, value)));
  expect(keys.filter((key) => key !== undefined)).toEqual([]);
  expect(entryKinds.valueKey(named(kind, name, '7'))).toContain('"7"');
  expect(entryKinds.valueKey(named(kind, 'other', '7'))).toBeUndefined();
});

test('there is an example of every kind', () => {
  const kinds = new Set([...golden.values, ...golden.others].map(({ text }) => read(text).kind));
  expect([...kinds].toSorted()).toEqual([...entryKinds.all].toSorted());
});

test('a kind it does not know is told from a senseless body', () => {
  expect(entryKinds.has('note')).toBe(true);
  expect(['poll.opened', 'constructor', '__proto__'].some((kind) => entryKinds.has(kind))).toBe(
    false,
  );
});

test('the kinds that count from a limited member are those of 3-security, 3.5, and choices', () => {
  const counted = entryKinds.all.filter((kind) => entryKinds.fromLimited(kind as EntryKind));
  expect(counted.toSorted()).toEqual([
    'account.state',
    'account.using',
    'box.info',
    'box.update',
    'choices',
    'command.result',
    'msg.agent',
    'msg.file',
    'msg.user',
    'note',
    'queue',
    'report',
    'session.created',
    'session.state',
    'turn.ended',
    'visual',
  ]);
});

// The rule for lists in `carry-over`. What is found is an item with neither a text `id` nor a text
// `name`, however deep.
type Nameless<T> = T extends readonly (infer Item)[]
  ? Item extends object
    ? Item extends { id: string } | { name: string }
      ? NamelessIn<Item>
      : Item
    : never
  : T extends object
    ? NamelessIn<T>
    : never;
type NamelessIn<T> = { [K in keyof T]-?: Nameless<T[K]> }[keyof T];

test('every item of every list in an entry has an id or a name', () => {
  expectTypeOf<Nameless<{ deep: { list: { at: number }[] | null } }>>().toEqualTypeOf<{
    at: number;
  }>();
  expectTypeOf<Nameless<EntryBodies>>().toBeNever();
  expectTypeOf<Nameless<SettingValues>>().toBeNever();
});

const listsIn = (value: unknown): unknown[][] => {
  if (typeof value !== 'object' || value === null) return [];
  const inside = Object.values(value).flatMap((one) => listsIn(one));
  return Array.isArray(value) ? [value, ...inside] : inside;
};
const isTwice = (list: unknown[]): boolean => {
  const found = list
    .filter((item) => typeof item === 'object' && item !== null)
    .map((item) => ('id' in item ? ['id', item.id] : ['name', 'name' in item && item.name]));
  return new Set(found.map((one) => JSON.stringify(one))).size < found.length;
};

test('and no other in the list has the same', () => {
  expect(isTwice([{ name: 'a' }, { name: 'a' }])).toBe(true);
  const lists = [...golden.values, ...golden.others].flatMap(({ text }) =>
    listsIn(read(text).body),
  );
  expect(lists.filter((list) => isTwice(list))).toEqual([]);
});
