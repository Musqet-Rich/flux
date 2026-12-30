// @full-writes
import { join } from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';

import { added, person, removed } from '../../test/people.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { DisputedMemberError } from './disputed-member-error.ts';
import type { Members } from './members.ts';
import { members } from './members.ts';
import { membersFile } from './members-file.ts';
import { NotAMemberError } from './not-a-member-error.ts';
import { OtherTypeError } from './other-type-error.ts';
import { RemovedMemberError } from './removed-member-error.ts';

// The type of a member is for good (3-security, 2.1). B is this box, A is honest, T is a thief.

const [b, a, t, x] = await Promise.all([person(), person(), person(), person()]);
const warn = vi.fn<(sentence: string) => void>();

let path = '';
let store: Members;

const open = async (): Promise<void> => {
  store = await members(membersFile(path), b.id, path, () => 100, warn);
};
const reopen = async (): Promise<void> => {
  store.close();
  await open();
};

beforeEach(async () => {
  warn.mockClear();
  path = join(await tempFolder(), 'members.db');
  const first = membersFile(path);
  first.begin(b.id, { text: added(b, b), heard: 100 });
  first.close();
  await open();
  await store.add({ key: a.key, type: 'full' });
  await store.add({ key: t.key, type: 'full' });
  return () => {
    store.close();
  };
});

// What is passed on of it to a full box.
const bring = async (from: { id: string }, ...texts: readonly string[]): Promise<string[]> =>
  (await store.take([{ from: from.id, texts }])).for(b.id);
const keep = (id: string): string => store.keep(id).for(b.id).join('');
const typeOf = (id: string): string | undefined => store.all().find((one) => one.id === id)?.type;
// The type is any text here, as one from a later 3.x.
const typedAs = (type: string, text: string): string =>
  JSON.stringify({ ...(JSON.parse(text) as object), type });

test('a thief can make neither another box nor this one count as limited', async () => {
  const lies = [a, b].map((one) => added(one, t, { type: 'limited' }));
  const both = (): boolean[] => [a, b].map(({ id }) => store.isFull(id));
  // Not taken, so not passed on either.
  expect(await bring(t, ...lies)).toEqual([]);
  expect(both()).toEqual([true, true]);
  // What A brings still counts.
  expect(await bring(a, removed(t))).toEqual([removed(t)]);
  expect(both()).toEqual([true, true]);
  await reopen();
  expect(both()).toEqual([true, true]);
  expect(store.listFor(a.id).records.join('')).not.toContain('limited');
});

test('nobody can raise a limited member', async () => {
  await store.add({ key: x.key, type: 'limited' });
  expect(await bring(t, added(x, t), added(x, t, { type: 'app' }))).toEqual([]);
  await reopen();
  expect(typeOf(x.id)).toBe('limited');
});

test('the same type again adds what it was added through', async () => {
  const again = added(t, a);
  expect(await bring(a, again)).toEqual([again]);
  expect(store.all().find(({ id }) => id === t.id)?.through).toEqual([a.id, b.id].toSorted());
  expect(warn).not.toHaveBeenCalled();
});

test('says once for each member that somebody gives it another type', async () => {
  const lie = added(a, t, { type: 'limited' });
  await bring(t, lie);
  await bring(t, lie);
  expect(warn).toHaveBeenCalledOnce();
  expect(warn.mock.lastCall?.[0]).toContain(`member ${t.id} gives member ${a.id} another type`);
  await bring(t, added(b, t, { type: 'app' }));
  expect(warn).toHaveBeenCalledTimes(2);
});

test('of two types that come at once for a new one, the less powerful counts', async () => {
  const low = added(x, t, { type: 'limited' });
  const taken = await store.take([
    { from: a.id, texts: [added(x, a)] },
    { from: t.id, texts: [low] },
  ]);
  expect(taken.for(b.id)).toEqual([low]);
  expect(typeOf(x.id)).toBe('limited');
});

test('an approval at this box changes no type either, and says so', async () => {
  await expect(store.add({ key: a.key, type: 'limited' })).rejects.toThrow(OtherTypeError);
  expect(store.isFull(a.id)).toBe(true);
  await store.add({ key: a.key, type: 'full' });
});

test('one that was removed is told to need a new key, whatever type it is to have', async () => {
  store.remove(a.id);
  await expect(store.add({ key: a.key, type: 'app' })).rejects.toThrow(RemovedMemberError);
  expect(store.standing(a.id)).toBe('removed');
});

test('one that is only said to be removed is not stored, or it would be let in unasked later', async () => {
  await store.take([
    { from: a.id, texts: [removed(t), removed(x)] },
    { from: t.id, texts: [removed(a)] },
  ]);
  await expect(store.add({ key: x.key, type: 'app' })).rejects.toThrow(DisputedMemberError);
  store.remove(a.id);
  expect(store.standing(x.id)).toBe('stranger');
  await store.add({ key: x.key, type: 'app' });
  expect(store.standing(x.id)).toBe('served');
});

test('keep writes a new record through this box, with the type and the name it had', async () => {
  await bring(t, added(x, t, { type: 'app', name: 'Phone' }));
  await bring(a, removed(t));
  expect(store.standing(x.id)).toBe('unanswered');
  const text = keep(x.id);
  expect(JSON.parse(text)).toEqual({
    kind: 'add',
    id: x.id,
    type: 'app',
    key: x.key,
    time: 100,
    through: b.id,
    name: 'Phone',
  });
  expect(store.standing(x.id)).toBe('served');
  await reopen();
  expect(store.standing(x.id)).toBe('served');
});

test('keep repeats a type that this box does not know, letter for letter', async () => {
  const type = 'Helper "2" é';
  await bring(t, typedAs(type, added(x, t)));
  await bring(a, removed(t));
  expect(typeOf(x.id)).toBe('limited');
  expect(JSON.parse(keep(x.id))).toMatchObject({ type, id: x.id, through: b.id });
  // Also a second time, and after a restart, from what is stored.
  expect(JSON.parse(keep(x.id))).toMatchObject({ type });
  await reopen();
  expect(JSON.parse(keep(x.id))).toMatchObject({ type });
  // Such a record counts elsewhere as the same type, and "limited" is another.
  expect(await bring(a, typedAs('limited', added(x, a)))).toEqual([]);
  expect(await bring(a, typedAs(type, added(x, a)))).toHaveLength(1);
  expect(warn).toHaveBeenCalledOnce();
});

test('there is no keep for a stranger or for one that was removed', async () => {
  await bring(a, removed(t));
  expect(() => store.keep(x.id)).toThrow(NotAMemberError);
  expect(() => store.keep(t.id)).toThrow(NotAMemberError);
});
