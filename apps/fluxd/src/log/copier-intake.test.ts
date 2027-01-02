// @full-writes
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Boxes, TestBox } from './test/boxes.ts';
import { testBoxes } from './test/boxes.ts';
import { logs } from './test/logs.ts';
import type { Net } from './test/net.ts';
import { random } from './test/random.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

const [a, b, c, l] = [logs.boxId('a'), logs.boxId('b'), logs.boxId('c'), logs.limited];
const day = 24 * 60 * 60 * 1000;

let boxes: Boxes;
let lines: Net;
let now = 0;
beforeEach(() => {
  now = 20_000 * day;
  boxes = testBoxes(() => now);
  ({ lines } = boxes);
});
afterEach(() => {
  boxes.close();
});

const nameOf = (at: number): string => logs.writer('limited', `run${at}`).log;
const write = ({ store }: TestBox, count: number): void => {
  logs.give(
    store,
    ...Array.from({ length: count }, (_, at) =>
      logs.writer('limited', `run${at}`).text('later', {}),
    ),
  );
};
const countOf = ({ store }: TestBox): number => Object.keys(store.held()).length;
const have = { method: 'log.have' as const, params: { logs: {} } };

test('what is over today is asked for on another day, and nobody waits for it meanwhile', () => {
  const [one, two] = [boxes.start(a), boxes.start(l)];
  write(two, 120);
  lines.join(a, l);
  lines.settle();
  expect(countOf(one)).toBe(50);
  expect(one.copier.isCaughtUp(l)).toBe(true);
  const asked = boxes.asked('log.page').length;
  one.copier.resume();
  lines.settle();
  expect(boxes.asked('log.page')).toHaveLength(asked);
  now += day;
  one.copier.resume();
  lines.settle();
  expect(countOf(one)).toBe(100);
  now += day;
  one.copier.resume();
  lines.settle();
  expect(one.store.held()).toEqual(two.store.held());
});

test('until something calls `resume`, the next line on another day goes on with what was over', () => {
  const [one, two] = [boxes.start(a), boxes.start(l)];
  write(two, 60);
  lines.join(a, l);
  lines.settle();
  now += day;
  const written = two.store.append([{ kind: 'box.info', body: { version: '3', features: [] } }]);
  two.copier.wrote(written);
  lines.settle();
  expect(one.store.held()).toEqual(two.store.held());
});

test('no page is asked of a member that has brought all its bytes, also for what it sends live', () => {
  const [one, two] = [boxes.start(a), boxes.start(l)];
  const by = logs.writer('limited');
  logs.give(two.store, by.text('later', {}));
  lines.join(a, l);
  lines.settle();
  logs.edit(one.world.folder, 'UPDATE intake SET bytes = 100000000');
  const texts = [1, 2, 3].map(() => by.text('later', {}));
  logs.give(two.store, ...texts);
  const asked = boxes.asked('log.page').length;
  for (const text of texts) one.copier.told(l, [text]);
  lines.settle();
  expect(one.store.last(by.log)).toBe(1);
  expect(boxes.asked('log.page')).toHaveLength(asked);
  now += day;
  one.copier.resume();
  lines.settle();
  expect(one.store.last(by.log)).toBe(4);
});

test('of a page that goes over the limit the first part is taken, and the rest another day', () => {
  const [one, two] = [boxes.start(a), boxes.start(l)];
  const by = logs.writer('limited');
  const text = by.text('later', {});
  logs.give(one.store, text);
  one.store.take([logs.writer('limited', 'other').text('later', {})], undefined, l);
  logs.give(two.store, text, by.text('later', {}), by.text('later', { filling: 'x'.repeat(500) }));
  logs.edit(one.world.folder, 'UPDATE intake SET bytes = 100000000 - 400');
  lines.join(a, l);
  lines.settle();
  expect(one.store.last(by.log)).toBe(2);
  expect(boxes.asked('log.page')).toHaveLength(1);
  now += day;
  one.copier.resume();
  lines.settle();
  expect(one.store.last(by.log)).toBe(3);
});

test('a member with too many new logs still brings on the same day what it wrote in a known one', () => {
  const [one, two] = [boxes.start(a), boxes.start(l)];
  const known = logs.writer('limited', 'known');
  logs.give(two.store, known.text('later', {}));
  lines.join(a, l);
  lines.settle();
  write(two, 60);
  lines.cut(a, l);
  lines.join(a, l);
  lines.settle();
  expect(one.store.overToday(l)).toBe('logs');
  lines.cut(a, l);
  logs.give(two.store, known.text('later', {}));
  lines.join(a, l);
  lines.settle();
  expect(one.store.last(known.log)).toBe(2);
  expect(countOf(one)).toBe(50);
});

test('a log that was put off goes on the same day once another full box has begun it', () => {
  const [one, two, three] = [boxes.start(a), boxes.start(b), boxes.start(l)];
  write(three, 50);
  lines.join(a, l);
  lines.settle();
  const late = logs.writer('limited', 'late');
  const [first, second] = [late.text('later', {}), late.text('later', {})];
  logs.give(three.store, first, second);
  one.copier.told(l, [second]);
  lines.settle();
  one.copier.told(l, [logs.writer('limited', 'later').text('later', {})]);
  lines.settle();
  expect([one.store.overToday(l), one.store.last(late.log)]).toEqual(['logs', 0]);
  logs.give(two.store, first);
  lines.join(a, b);
  lines.settle();
  expect(one.store.last(late.log)).toBe(2);
});

test('a member that is over gets the same from another full box that has it', () => {
  const [one, two, three] = [boxes.start(a), boxes.start(b), boxes.start(l)];
  write(three, 60);
  write(two, 60);
  lines.join(a, l);
  lines.settle();
  expect(countOf(one)).toBe(50);
  lines.join(a, b);
  lines.settle();
  expect(countOf(one)).toBe(60);
});

test('what a full box passes on is taken whole, however much it is', () => {
  const [one, two] = [boxes.start(a), boxes.start(b)];
  write(two, 60);
  lines.join(a, b);
  lines.settle();
  expect(countOf(one)).toBe(60);
  const later = logs.writer('limited', 'later').text('later', {});
  logs.give(two.store, later);
  one.copier.told(b, [later]);
  expect(countOf(one)).toBe(61);
  expect(() => logs.table(one.world.folder, 'intake')).toThrow('no such table');
});

test('however many logs it claims to have, they are looked at once, and not at each message', () => {
  const one = boxes.start(a);
  lines.join(a, l);
  one.store.take(
    Array.from({ length: 51 }, (_, at) => logs.writer('limited', `old${at}`).text('later', {})),
    undefined,
    l,
  );
  const claimed = Object.fromEntries(Array.from({ length: 5000 }, (_, at) => [nameOf(at), 1]));
  one.copier.answered(l, have, { logs: claimed });
  expect(boxes.asked('log.page')).toEqual([]);
  const last = vi.spyOn(one.store, 'last');
  for (let count = 0; count < 5; count += 1) one.copier.resume();
  expect(last).not.toHaveBeenCalled();
});

test.each([1, 2])('whatever the order, all full boxes have the same in the end: %i', (seed) => {
  const dice = random(seed);
  const full = [a, b, c].map((id) => boxes.start(id));
  const member = boxes.start(l);
  write(member, 60);
  for (const id of [a, b, c]) lines.join(id, l);
  for (let count = dice.below(150); count > 0; count -= 1) lines.step(dice);
  for (const [one, other] of [
    [a, b],
    [b, c],
  ] as const)
    lines.join(one, other);
  for (let days = 0; days < 2; days += 1) {
    lines.settle(dice);
    now += day;
    for (const { copier } of full) copier.resume();
  }
  lines.settle(dice);
  for (const { store } of full) expect(store.held()).toEqual(member.store.held());
});
