import { afterEach, beforeEach, expect, test } from 'vitest';

import type { Boxes, TestBox } from './test/boxes.ts';
import { testBoxes } from './test/boxes.ts';
import { logs } from './test/logs.ts';
import type { Net } from './test/net.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => logs.boxId(name)) as [
  string,
  string,
  string,
  string,
];

let boxes: Boxes;
let lines: Net;
beforeEach(() => {
  boxes = testBoxes();
  ({ lines } = boxes);
});
afterEach(() => {
  boxes.close();
});

const value = ({ store }: Pick<TestBox, 'store'>): unknown =>
  store.values('setting')[0]?.body.value;

test('new entries go to every full box at once, without being asked for', () => {
  const [one, two] = [boxes.start(a), boxes.start(b)];
  lines.join(a, b);
  lines.settle();
  lines.sent.length = 0;
  boxes.write(one, 1);
  lines.settle();
  expect(value(two)).toBe(100_001);
  expect(lines.sent.map(({ message }) => message.sort)).toEqual(['tell']);
});

// Many writes, and each waits for the drive.
test(
  'a box in the middle passes on what it gets, both at once and page by page',
  { timeout: 60_000 },
  () => {
    const [one, , three] = [boxes.start(a), boxes.start(b), boxes.start(c)];
    for (let at = 1; at <= 6; at += 1) boxes.write(one, at, 100_000);
    lines.join(b, c);
    lines.settle();
    lines.join(a, b);
    lines.settle();
    expect(three.store.last(one.store.log)).toBe(6);
    boxes.write(one, 7);
    lines.settle();
    expect(value(three)).toBe(100_007);
  },
);

test('three boxes that are all connected do not send one entry round in circles', () => {
  const [one] = [boxes.start(a), boxes.start(b), boxes.start(c)];
  lines.join(a, b);
  lines.join(b, c);
  lines.join(a, c);
  lines.settle();
  lines.sent.length = 0;
  boxes.write(one, 1);
  lines.settle();
  expect(lines.sent.length).toBeLessThanOrEqual(4);
});

test('a live entry that leaves a gap makes the box ask for what is missing', () => {
  const [one, two] = [boxes.start(a), boxes.start(b)];
  lines.join(a, b);
  lines.settle();
  one.store.append([{ kind: 'setting', body: { name: 'send', value: 'queue' } }]);
  boxes.write(one, 2);
  lines.settle();
  expect(two.store.last(one.store.log)).toBe(2);
});

test('an entry is passed on once, and only to those that have not shown it', () => {
  const one = boxes.start(a);
  const by = logs.writer('w');
  const [first, second] = [by.text('later', {}), by.text('later', {})];
  for (const peer of [b, c, d]) lines.join(a, peer);
  one.copier.told(b, [first]);
  one.copier.told(c, [first]);
  expect(boxes.told()).toEqual([c, d]);
  one.copier.have(c, { logs: { [by.log]: 2 } });
  lines.sent.length = 0;
  one.copier.told(b, [second]);
  expect(boxes.told()).toEqual([d]);
});

test('that a page came is said only to those that have not shown they hold it', () => {
  const one = boxes.start(a);
  const by = logs.writer('w');
  const entries = [by.text('later', {}), by.text('later', {})];
  for (const peer of [b, c, d]) lines.join(a, peer);
  one.copier.have(b, { logs: { [by.log]: 1 } });
  one.copier.have(c, { logs: { [by.log]: 2 } });
  lines.sent.length = 0;
  // More than it had said, as it wrote on.
  const ask = { method: 'log.page' as const, params: { log: by.log, after: 0 } };
  one.copier.answered(b, ask, { entries });
  expect(boxes.askedOf('log.have')).toEqual([d]);
});

test('much that was written at once is sent in messages no larger than a page', () => {
  const [one, two] = [boxes.start(a), boxes.start(b)];
  lines.join(a, b);
  lines.settle();
  lines.sent.length = 0;
  const filling = 'x'.repeat(100_000);
  const body = { name: 'send', value: 'queue', filling };
  one.copier.wrote(one.store.append(Array.from({ length: 5 }, () => ({ kind: 'setting', body }))));
  expect(lines.sent.map(({ message }) => message)).toMatchObject(
    [2, 2, 1].map((length) => ({ sort: 'tell', entries: { length } })),
  );
  lines.settle();
  expect(two.store.last(one.store.log)).toBe(5);
  expect(boxes.asked('log.page')).toEqual([]);
});
