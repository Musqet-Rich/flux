import { expect, test } from 'vitest';

import type { Person } from '../../test/scripted-box.ts';
import { add, person, remove } from '../../test/scripted-box.ts';
import type { HeldRecord } from './member-list.ts';
import { memberList } from './member-list.ts';
import { readRecords } from './read-records.ts';

const people = async (): Promise<Record<'a' | 'b' | 'c', Person>> => {
  const [a, b, c] = await Promise.all([person(), person(), person()]);
  return { a, b, c };
};

// The list after each of these came, one after the other.
const after = async (...brought: [from: Person, ...texts: string[]][]): Promise<HeldRecord[]> => {
  const read = await Promise.all(brought.map(([, ...texts]) => readRecords(texts)));
  return brought.reduce<HeldRecord[]>(
    (held, [{ id }], at) => memberList.take(held, read[at] ?? [], id),
    [],
  );
};
const typesIn = (held: readonly HeldRecord[]): string[] =>
  memberList.members(held, {}).map(({ type }) => type);

test('each record stays exactly as it came, once, and in its order', async () => {
  const { a, b, c } = await people();
  const later = `{ "kind":"glow",  "id":"${c.id}","x":1 }`;
  const texts = [add(a, 'full', a, { glow: [1] }), later, add(b, 'app', a)];
  const held = await after([a, ...texts], [a, ...texts], [c, ...texts.toReversed()]);
  expect(held.map(({ text }) => text)).toEqual(texts);
  expect(memberList.toPassOn(held)).toEqual(texts);
});

test('what does not read, or has the id of another, is left out', async () => {
  const { a, b, c } = await people();
  const stolen = add({ id: b.id, pair: c.pair }, 'app', a);
  const held = await after([a, 'x', '[]', stolen, add(b, 'app', a)]);
  expect(held.map(({ text }) => text)).toEqual([add(b, 'app', a)]);
});

test('a removal wins over every `add`, before it and after', async () => {
  const { a, b } = await people();
  const own = add(a, 'full', a);
  const orders = [
    [own, add(b, 'full', a), remove(b)],
    [own, remove(b), add(b, 'full', a)],
    [own, add(b, 'full', a), remove(b), add(b, 'full', a, { time: 9000 })],
  ];
  const lists = await Promise.all(orders.map((texts) => after([a, ...texts])));
  expect(lists.map((held) => memberList.fullBoxes(held).map(({ id }) => id))).toEqual([
    [a.id],
    [a.id],
    [a.id],
  ]);
  expect(lists.map((held) => memberList.members(held, {}).length)).toEqual([1, 1, 1]);
});

test('the first type of a member stays, and another is not kept', async () => {
  const { a, b } = await people();
  const held = await after([a, add(b, 'full', a)], [a, add(b, 'limited', a), add(b, 'app', a)]);
  expect(held).toHaveLength(1);
  expect(typesIn(held)).toEqual(['full']);
});

test('of two types that come together the one that may do less counts', async () => {
  const { a, b } = await people();
  const types = ['full', 'limited', 'app'].map((type) => add(b, type, a));
  expect(typesIn(await after([a, ...types]))).toEqual(['limited']);
  expect(typesIn(await after([a, ...types.toReversed()]))).toEqual(['limited']);
  const later = [add(b, 'b-type', a), add(b, 'a-type', a)];
  const [one, other] = [await after([a, ...later]), await after([a, ...later.toReversed()])];
  expect(one).toEqual(other);
  expect(one).toHaveLength(1);
});

test('nothing that only a removed box brought is used or passed on', async () => {
  const { a, b, c } = await people();
  const held = await after(
    [a, add(a, 'full', a), add(b, 'full', a)],
    [b, add(c, 'full', b)],
    [a, remove(b)],
  );
  expect(memberList.fullBoxes(held).map(({ id }) => id)).toEqual([a.id]);
  expect(memberList.toPassOn(held)).not.toContain(add(c, 'full', b));
});

test('a removal is passed on once a second box has told of it', async () => {
  const { a, b, c } = await people();
  const held = await after([a, add(a, 'full', a), remove(c)]);
  expect(memberList.toPassOn(held)).toEqual([add(a, 'full', a)]);
  // The same box again is not a second one.
  const twice = await after([a, add(a, 'full', a), remove(c)], [a, remove(c)]);
  expect(memberList.toPassOn(twice)).not.toContain(remove(c));
  const both = await after([a, add(a, 'full', a), remove(c)], [b, remove(c)]);
  expect(memberList.toPassOn(both)).toContain(remove(c));
});

test('the word of a removed box is not a second one', async () => {
  const { a, b, c } = await people();
  const gone = await person();
  const list = [a, b, c, gone].map((one) => add(one, 'full', a));
  const held = await after([a, ...list, remove(b)], [b, remove(gone)], [c, remove(gone)]);
  expect(memberList.toPassOn(held)).not.toContain(remove(gone));
  expect(memberList.inDispute(held).map(({ id }) => id)).toEqual([b.id, gone.id]);
});

test('two boxes that tell of one removal in other words are two', async () => {
  const { a, b, c } = await people();
  const timed = JSON.stringify({ kind: 'remove', id: c.id, time: 5 });
  const held = await after([a, add(c, 'full', a), remove(c)], [b, timed]);
  expect(memberList.toPassOn(held)).toEqual([add(c, 'full', a), remove(c), timed]);
  expect(memberList.inDispute(held)).toEqual([]);
});

test('only a full box can be in dispute', async () => {
  const { a, b, c } = await people();
  const held = await after([a, add(b, 'limited', a), add(c, 'app', a), remove(b), remove(c)]);
  expect(memberList.inDispute(held)).toEqual([]);
});

test('the newest name is shown, cleaned, with the first of all else', async () => {
  const { a, b } = await people();
  const held = await after(
    [a, add(b, 'app', a, { name: 'Old', time: 1 })],
    [a, add(b, 'app', b, { name: '\u202ENew\u0000\nname', time: 3 })],
    [a, add(b, 'app', a, { name: 'Middle', time: 2 })],
  );
  expect(memberList.members(held, { [b.id]: 4 })).toEqual([
    { id: b.id, type: 'app', name: 'New name', through: a.id, time: 1, heard: 4 },
  ]);
});
