// @full-writes
import { entry } from '@flux/protocol';
import { afterEach, beforeEach, expect, onTestFinished, test } from 'vitest';

import type { Boxes, TestBox } from './test/boxes.ts';
import { testBoxes } from './test/boxes.ts';
import { logs } from './test/logs.ts';
import type { Net } from './test/net.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// What becomes of an entry that the disk of a box has damaged, while others have a good copy or not.

const [a, b, c] = ['a', 'b', 'c'].map((name) => logs.boxId(name)) as [string, string, string];

let boxes: Boxes;
let lines: Net;
beforeEach(() => {
  boxes = testBoxes();
  ({ lines } = boxes);
});
afterEach(() => {
  boxes.close();
});

const spoil = ({ world, store }: TestBox, log: string, ...seqs: number[]): void => {
  const list = seqs.join(',');
  logs.edit(
    world.folder,
    `UPDATE entries SET text = '{' WHERE log = '${log}' AND seq IN (${list})`,
  );
  // Anything that reads it notices.
  store.after(log, 0);
};
const start = (...ids: string[]): TestBox[] => ids.map((id) => boxes.start(id));
const joinAll = (...ids: string[]): void => {
  for (const [at, one] of ids.entries())
    for (const other of ids.slice(at + 1)) lines.join(one, other);
  lines.settle();
};
const hole = (log: string, seq: number): string => entry.writeHole(log, seq);
const theirs = logs.writer('gone');
const settings = (count: number): string[] => {
  const by = logs.writer('gone');
  return Array.from({ length: count }, (_, at) =>
    by.text('setting', { name: 'compact-at', value: 100_000 + at }),
  );
};

test('a good copy is got from whoever has one, and nothing is lost', () => {
  const [one, two, three] = start(a, b, c) as [TestBox, TestBox, TestBox];
  const texts = settings(4);
  for (const { store } of [one, three]) logs.give(store, ...texts);
  spoil(one, theirs.log, 2, 3);
  joinAll(a, b, c);
  for (const { store } of [one, two, three]) expect(store.after(theirs.log, 0)).toEqual(texts);
  expect(one.store.odd()).toEqual({ senseless: 0, damaged: 0, lost: 0 });
});

test('also of the log that the box writes itself', () => {
  const [one, two] = start(a, b) as [TestBox, TestBox];
  joinAll(a, b);
  for (let at = 1; at <= 3; at += 1) boxes.write(one, at);
  lines.settle();
  const texts = two.store.after(one.store.log, 0);
  spoil(one, one.store.log, 2);
  boxes.write(one, 4);
  one.copier.resume();
  lines.settle();
  expect(one.store.after(one.store.log, 0).slice(0, 3)).toEqual(texts);
  expect(two.store.held()).toEqual(one.store.held());
  expect(one.store.whole(one.store.log)).toBe(4);
});

test('what no other box has becomes a hole, is counted, and the rest goes on', () => {
  const [one, two] = start(a, b) as [TestBox, TestBox];
  const texts = settings(5);
  logs.give(one.store, ...texts);
  spoil(one, theirs.log, 2, 4);
  joinAll(a, b);
  const now = [texts[0], hole(theirs.log, 2), texts[2], hole(theirs.log, 4), texts[4]];
  expect(one.store.after(theirs.log, 0)).toEqual(now);
  expect(two.store.after(theirs.log, 0)).toEqual(now);
  expect(one.store.odd()).toEqual({ senseless: 0, damaged: 0, lost: 2 });
  expect(two.store.odd().lost).toBe(0);
  expect([one.copier.isCaughtUp(b), two.copier.isCaughtUp(a)]).toEqual([true, true]);
  // Also after everything was worked out again.
  one.store.close();
  expect(one.world.open({ box: a, version: '3.0.1' }).odd().lost).toBe(2);
});

test('also in the log that the box writes itself', () => {
  const [one, two] = start(a, b) as [TestBox, TestBox];
  for (let at = 1; at <= 3; at += 1) boxes.write(one, at);
  const { log } = one.store;
  spoil(one, log, 3);
  joinAll(a, b);
  expect(two.store.after(log, 2)).toEqual([hole(log, 3)]);
  boxes.write(one, 4);
  lines.settle();
  expect(two.store.whole(log)).toBe(4);
});

test('while a full box is away it waits, and takes the good copy that one brings', () => {
  const [one, , three] = start(a, b, c) as [TestBox, TestBox, TestBox];
  const texts = settings(3);
  for (const { store } of [one, three]) logs.give(store, ...texts);
  spoil(one, theirs.log, 2);
  joinAll(a, b);
  expect(one.store.odd()).toEqual({ senseless: 0, damaged: 1, lost: 0 });
  expect(one.store.whole(theirs.log)).toBe(1);
  // It has answered, and is not asked again and again.
  const before = boxes.asked('log.page', a).length;
  one.copier.resume();
  expect(boxes.asked('log.page', a)).toHaveLength(before);
  lines.join(a, c);
  lines.settle();
  expect(one.store.after(theirs.log, 0)).toEqual(texts);
});

test('those that answered need not all be there at once', () => {
  const [one] = start(a, b, c) as [TestBox, TestBox, TestBox];
  logs.give(one.store, ...settings(3));
  spoil(one, theirs.log, 2);
  joinAll(a, b);
  lines.cut(a, b);
  lines.join(a, c);
  lines.settle();
  expect(one.store.odd()).toEqual({ senseless: 0, damaged: 0, lost: 1 });
});

// A few boxes more, for who has what when somebody is removed.
const withMembers = (others: string[]): { one: TestBox; texts: string[] } => {
  const world = logs.world();
  const store = world.open({ box: a });
  const copier = lines.add(a, store, boxes.isFull, () => others);
  const texts = settings(3);
  logs.give(store, ...texts);
  const one = { store, copier, world };
  spoil(one, theirs.log, 2);
  onTestFinished(world.close);
  return { one, texts };
};
const d = logs.boxId('d');
const remove = (others: string[], box: string): void => {
  others.splice(others.indexOf(box), 1);
};

test('one that answered is asked again when it is back, as it may have got a good copy', () => {
  const others = [b, c];
  const { one, texts } = withMembers(others);
  const [two] = start(b) as [TestBox];
  joinAll(a, b);
  lines.cut(a, b);
  logs.give(two.store, ...texts.slice(1));
  // The answer of c comes before a word of b.
  start(c);
  lines.join(a, c);
  lines.join(a, b);
  lines.settle();
  expect(one.store.after(theirs.log, 0)).toEqual(texts);
});

test('if one is removed before it answered, the answers of the others count no more', () => {
  const others = [b, c, d];
  const { one, texts } = withMembers(others);
  const [two] = start(b, d) as [TestBox, TestBox];
  joinAll(a, b);
  lines.cut(a, b);
  // From c, which is then removed.
  logs.give(two.store, ...texts.slice(1));
  remove(others, c);
  joinAll(a, d);
  expect(one.store.odd()).toEqual({ senseless: 0, damaged: 1, lost: 0 });
  joinAll(a, b);
  expect(one.store.after(theirs.log, 0)).toEqual(texts);
});

test('if one is removed that had answered, or a new one comes, the other answers stand', () => {
  const others = [b, c, d];
  const { one } = withMembers(others);
  start(b, c, d);
  joinAll(a, b);
  lines.cut(a, b);
  joinAll(a, c);
  lines.cut(a, c);
  remove(others, c);
  joinAll(a, d);
  expect(one.store.odd()).toEqual({ senseless: 0, damaged: 0, lost: 1 });
});

test('what was put right and is damaged again is searched for anew', () => {
  const others = [b, c];
  const { one, texts } = withMembers(others);
  const [two] = start(b, c) as [TestBox, TestBox];
  joinAll(a, b);
  logs.give(two.store, ...texts.slice(1));
  one.copier.told(b, texts);
  expect(one.store.odd().damaged).toBe(0);
  spoil(one, theirs.log, 2);
  joinAll(a, c);
  expect(one.store.after(theirs.log, 0)).toEqual(texts);
});

test('a box that put an entry right here still gets what it lacks itself', () => {
  const [one, two] = start(a, b) as [TestBox, TestBox];
  const texts = settings(10);
  logs.give(one.store, ...texts);
  logs.give(two.store, ...texts.slice(0, 4));
  spoil(one, theirs.log, 2);
  joinAll(a, b);
  expect(one.store.after(theirs.log, 0)).toEqual(texts);
  expect(two.store.after(theirs.log, 0)).toEqual(texts);
});

test('each is asked once, and only one at a time', () => {
  const [one] = start(a, b, c) as [TestBox, TestBox, TestBox];
  logs.give(one.store, ...settings(3));
  spoil(one, theirs.log, 2);
  lines.join(a, b);
  lines.join(a, c);
  lines.settle();
  expect(boxes.asked('log.page', a)).toEqual([
    { log: theirs.log, after: 1 },
    { log: theirs.log, after: 1 },
  ]);
  expect(one.store.odd().lost).toBe(1);
});

test('a box that has no other gives all of it up', () => {
  const [one] = start(a) as [TestBox];
  logs.give(one.store, ...settings(4));
  spoil(one, theirs.log, 2, 3);
  one.copier.resume();
  expect(one.store.odd()).toEqual({ senseless: 0, damaged: 0, lost: 2 });
  expect(one.store.whole(theirs.log)).toBe(4);
});

test('a limited member is waited for only if it wrote the log', () => {
  const [one] = start(a, b, logs.limited) as [TestBox, TestBox, TestBox];
  const by = logs.writer('limited');
  const its = by.text('later', {});
  logs.give(one.store, ...settings(1), its);
  spoil(one, theirs.log, 1);
  spoil(one, by.log, 1);
  joinAll(a, b);
  expect(one.store.odd()).toEqual({ senseless: 0, damaged: 1, lost: 1 });
  expect(one.store.damaged()).toEqual([{ log: by.log, seq: 1 }]);
});

test('and gives back what it still has of its own', () => {
  const [one, two] = start(a, logs.limited) as [TestBox, TestBox];
  boxes.write(two, 1);
  boxes.write(two, 2);
  joinAll(a, logs.limited);
  const { log } = two.store;
  const texts = two.store.after(log, 0);
  expect(texts).toHaveLength(2);
  expect(one.store.after(log, 0)).toEqual(texts);
  spoil(one, log, 1);
  one.copier.resume();
  lines.settle();
  expect(one.store.after(log, 0)).toEqual(texts);
});

test('one that gives no page has not answered, and is asked again when it is back', () => {
  const [one, two] = start(a, b) as [TestBox, TestBox];
  logs.give(one.store, ...settings(2));
  spoil(one, theirs.log, 2);
  const { page } = two.copier;
  two.copier.page = () => null;
  joinAll(a, b);
  expect(one.store.odd()).toEqual({ senseless: 0, damaged: 1, lost: 0 });
  two.copier.page = page;
  lines.cut(a, b);
  joinAll(a, b);
  expect(one.store.odd()).toEqual({ senseless: 0, damaged: 0, lost: 1 });
});

test('a limited member asks nobody and gives up nothing', () => {
  const [one] = start(logs.limited, a) as [TestBox, TestBox];
  boxes.write(one, 1);
  spoil(one, one.store.log, 1);
  joinAll(logs.limited, a);
  one.copier.resume();
  expect(boxes.asked('log.page', logs.limited)).toEqual([]);
  expect(one.store.odd()).toEqual({ senseless: 0, damaged: 1, lost: 0 });
});

test('only what is damaged can be given up, and its words are then in no file', () => {
  const [one] = start(a) as [TestBox];
  const by = logs.writer('gone');
  logs.give(one.store, by.text('later', { text: 'a secret' }), by.text('later', {}));
  one.store.giveUp({ log: by.log, seq: 1 });
  expect(one.store.odd().lost).toBe(0);
  logs.edit(one.world.folder, `UPDATE entries SET text = substr(text, 2) WHERE seq = 1`);
  one.store.after(by.log, 0);
  one.store.giveUp({ log: by.log, seq: 1 });
  expect(one.store.odd().lost).toBe(1);
  expect(logs.filesWith(one.world.folder, 'a secret')).toEqual([]);
});
