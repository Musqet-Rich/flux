import { expect, test } from 'vitest';

import type { Entry } from './entry.ts';
import { entry } from './entry.ts';
import type { EntryKind, KnownEntry } from './entry-kinds.ts';
import { entryKinds } from './entry-kinds.ts';
import golden from './golden/entry-kinds.json' with { type: 'json' };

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
    'choices',
    'command.result',
    'msg.agent',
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
