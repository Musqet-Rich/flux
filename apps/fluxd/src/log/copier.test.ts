// @full-writes
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { DiskFullError } from './disk-full-error.ts';
import type { LogStore } from './log-store.ts';
import type { Boxes, TestBox } from './test/boxes.ts';
import { testBoxes } from './test/boxes.ts';
import { logs } from './test/logs.ts';
import type { Net } from './test/net.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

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

const value = ({ store }: Pick<TestBox, 'store'>): unknown =>
  store.values('setting')[0]?.body.value;

test('two boxes end with the same entries, and each knows when it has caught up', () => {
  const [one, two] = [boxes.start(a), boxes.start(b)];
  for (let at = 1; at <= 5; at += 1) boxes.write(one, at);
  boxes.write(two, 6);
  lines.join(a, b);
  expect(one.copier.isCaughtUp(b)).toBe(false);
  lines.settle();
  expect(one.store.held()).toEqual({ [one.store.log]: 5, [two.store.log]: 1 });
  expect(two.store.held()).toEqual(one.store.held());
  expect([one.copier.isCaughtUp(b), two.copier.isCaughtUp(a)]).toEqual([true, true]);
  expect(one.copier.isCaughtUp(c)).toBe(false);
});

// Many writes, and each waits for the drive.
test(
  'a long log comes in pages, one at a time, and goes on after a break from what is held',
  { timeout: 60_000 },
  () => {
    const [one, two] = [boxes.start(a), boxes.start(b)];
    for (let at = 1; at <= 12; at += 1) boxes.write(one, at, 100_000);
    lines.join(a, b);
    while (two.store.last(one.store.log) < 6) lines.step();
    expect(boxes.asked('log.page', b)).toEqual(
      [0, 2, 4, 6].map((after) => ({ log: one.store.log, after })),
    );
    expect(two.copier.isCaughtUp(a)).toBe(false);
    lines.cut(a, b);
    lines.sent.length = 0;
    lines.join(a, b);
    lines.settle();
    expect(boxes.asked('log.page', b)[0]).toEqual({ log: one.store.log, after: 6 });
    expect(two.store.last(one.store.log)).toBe(12);
  },
);

test('of many logs only a few are asked for at once', () => {
  const [one] = [boxes.start(a), boxes.start(b)];
  const writers = Array.from({ length: 30 }, (_one, at) => logs.writer('c', `r${at}`));
  logs.give(one.store, ...writers.map((by) => by.text('later', {})));
  lines.join(a, b);
  while (boxes.asked('log.page').length === 0) lines.step();
  expect(boxes.asked('log.page')).toHaveLength(8);
  lines.settle();
  expect(boxes.asked('log.page')).toHaveLength(30);
});

test('a log is asked of one box at a time, and of another if that one goes away', () => {
  const [one, two, three] = [boxes.start(a), boxes.start(b), boxes.start(c)];
  boxes.write(one, 1);
  lines.join(a, b);
  lines.settle();
  lines.cut(a, b);
  lines.sent.length = 0;
  lines.join(a, c);
  lines.join(b, c);
  while (boxes.asked('log.page', c).length === 0) lines.step();
  three.copier.have(b, { logs: two.store.held() });
  three.copier.have(a, { logs: one.store.held() });
  expect(boxes.asked('log.page', c)).toHaveLength(1);
  lines.cut(String(boxes.askedOf('log.page')[0]), c);
  expect(boxes.asked('log.page', c)).toHaveLength(2);
  lines.settle();
  expect(value(three)).toBe(100_001);
});

test('an entry no reader takes stops that log only, and is not asked for again', () => {
  const one = boxes.start(a);
  const [bad, good] = [logs.writer('c', 'bad'), logs.writer('c', 'good')];
  lines.join(a, b);
  one.copier.have(b, { logs: { [bad.log]: 2, [good.log]: 1 } });
  const page = (log: string, ...entries: string[]): void => {
    one.copier.answered(b, { method: 'log.page', params: { log, after: 0 } }, { entries });
  };
  page(bad.log, bad.text('later', {}), '{');
  page(good.log, good.text('later', {}));
  expect(one.store.held()).toEqual({ [bad.log]: 1, [good.log]: 1 });
  // So a box can start to work.
  expect(one.copier.isCaughtUp(b)).toBe(true);
  lines.sent.length = 0;
  one.copier.have(b, { logs: { [bad.log]: 3 } });
  expect(boxes.asked('log.page')).toEqual([]);
});

test('what the disk damaged is not sent, and another box’s copy takes its place', () => {
  const [one, two, three] = [boxes.start(a), boxes.start(b), boxes.start(c)];
  const by = logs.writer('w');
  const texts = [1, 2, 3].map((at) => by.text('later', { at }));
  logs.give(one.store, ...texts);
  logs.give(three.store, ...texts);
  logs.edit(one.world.folder, "UPDATE entries SET text = '{' WHERE seq = 2");
  lines.join(a, b);
  lines.settle();
  expect(two.store.held()).toEqual({ [by.log]: 1 });
  expect(two.copier.isCaughtUp(a)).toBe(true);
  expect(one.store.odd()).toMatchObject({ damaged: 1 });
  lines.join(a, c);
  lines.settle();
  expect([one, two].map(({ store }) => store.after(by.log, 0))).toEqual([texts, texts]);
  expect(one.store.odd()).toMatchObject({ damaged: 0 });
});

test('a peer is known to have no more than it gave', () => {
  const [one] = [boxes.start(a), boxes.start(b), boxes.start(c)];
  const by = logs.writer('w');
  const texts = Array.from({ length: 5 }, (_, at) => by.text('later', { at }));
  const page = (after: number, ...entries: string[]): void => {
    one.copier.answered(b, { method: 'log.page', params: { log: by.log, after } }, { entries });
  };
  lines.join(a, b);
  lines.join(a, c);
  page(0, String(texts[0]), String(texts[0]));
  one.copier.told(c, texts.slice(1, 2));
  expect(boxes.told()).toContain(b);
  one.copier.told(c, texts.slice(2));
  // Also if it puts an entry right here, and then gives one that nobody can read.
  logs.edit(one.world.folder, "UPDATE entries SET text = '{' WHERE seq = 2");
  one.store.after(by.log, 0);
  lines.cut(a, b);
  lines.join(a, b);
  lines.sent.length = 0;
  page(1, String(texts[1]), '{');
  expect(one.store.whole(by.log)).toBe(5);
  expect(boxes.asked('log.have', a)).toContainEqual({ logs: { [by.log]: 5 } });
  expect(boxes.askedOf('log.have')).toContain(b);
});

test('a peer that says it has more than it gives is not asked for ever', () => {
  const one = boxes.start(a);
  const { log } = logs.writer('c');
  lines.add(b, boxes.start(b).store, boxes.isFull);
  lines.join(a, b);
  one.copier.have(b, { logs: { [log]: 5 } });
  expect(one.copier.isCaughtUp(b)).toBe(false);
  const ask = { method: 'log.page' as const, params: { log, after: 0 } };
  one.copier.answered(b, ask, { entries: [] });
  expect(one.copier.isCaughtUp(b)).toBe(true);
  expect(boxes.asked('log.page')).toHaveLength(1);
});

test.each([null, {}, { entries: [5] }, { entries: 'x' }])(
  'an answer that is none: %j',
  (result) => {
    const one = boxes.start(a);
    const { log } = logs.writer('c');
    lines.join(a, b);
    one.copier.have(b, { logs: { [log]: 5 } });
    one.copier.answered(b, { method: 'log.page', params: { log, after: 0 } }, result);
    one.copier.answered(b, { method: 'log.have', params: { logs: {} } }, result);
    expect(one.copier.isCaughtUp(b)).toBe(true);
    expect(boxes.asked('log.page')).toHaveLength(1);
  },
);

test('a page brings only the log that was asked for', () => {
  const one = boxes.start(a);
  const [wanted, other] = [logs.writer('c', 'x'), logs.writer('c', 'y')];
  lines.join(a, b);
  one.copier.have(b, { logs: { [wanted.log]: 1 } });
  const ask = { method: 'log.page' as const, params: { log: wanted.log, after: 0 } };
  one.copier.answered(b, ask, { entries: [other.text('later', {}), wanted.text('later', {})] });
  expect(one.store.held()).toEqual({ [wanted.log]: 1 });
});

test('a box put back to a backup writes a new log and gets its old one back', () => {
  const [one, two] = [boxes.start(a), boxes.start(b)];
  boxes.write(one, 1);
  const [first] = one.store.after(one.store.log, 0);
  boxes.write(one, 2);
  boxes.write(one, 3);
  lines.join(a, b);
  lines.settle();
  const old = one.store.log;
  lines.remove(a);

  const back = boxes.start(a);
  logs.give(back.store, String(first));
  boxes.write(back, 4);
  expect(back.store.log).not.toBe(old);
  lines.join(a, b);
  lines.settle();
  expect(back.store.held()).toEqual({ [old]: 3, [back.store.log]: 1 });
  expect(two.store.held()).toEqual(back.store.held());
  // It asks for them itself.
  expect(boxes.asked('give')).toEqual([]);
});

test('nobody is asked for the log this fluxd writes', () => {
  const one = boxes.start(a);
  lines.join(a, b);
  one.copier.have(b, { logs: { [one.store.log]: 9 } });
  expect(boxes.asked('log.page')).toEqual([]);
  expect(one.copier.isCaughtUp(b)).toBe(true);
});

test('what a peer writes later does not make a box that caught up lag behind', () => {
  const one = boxes.start(a);
  lines.join(a, b);
  one.copier.have(b, { logs: {} });
  one.copier.have(b, { logs: { [logs.writer('c').log]: 5 } });
  expect(one.copier.isCaughtUp(b)).toBe(true);
});

test('after a full disk copying goes on from what is held', () => {
  const [one, two] = [boxes.start(a), boxes.start(b)];
  boxes.write(one, 1);
  const take = vi.fn<LogStore['take']>(two.store.take).mockImplementationOnce(() => {
    throw new DiskFullError('test');
  });
  const other = lines.add(b, { ...two.store, take }, boxes.isFull);
  lines.join(a, b);
  expect(() => {
    lines.settle();
  }).toThrow(DiskFullError);
  other.resume();
  lines.settle();
  expect(value(two)).toBe(100_001);
});

test('what comes from a box that left is not looked at', () => {
  const one = boxes.start(a);
  const by = logs.writer('c');
  one.copier.told(b, [by.text('later', {})]);
  one.copier.answered(b, { method: 'log.have', params: { logs: {} } }, { logs: { [by.log]: 1 } });
  expect(one.copier.have(b, { logs: {} })).toBeNull();
  expect(one.store.held()).toEqual({});
});

test('so does a new entry that came while the disk was full', () => {
  const [one, two] = [boxes.start(a), boxes.start(b)];
  let take = two.store.take;
  const other = lines.add(b, { ...two.store, take: (...given) => take(...given) }, boxes.isFull);
  lines.join(a, b);
  boxes.write(one, 1);
  lines.settle();
  take = () => {
    throw new DiskFullError('test');
  };
  boxes.write(one, 2);
  expect(() => {
    lines.settle();
  }).toThrow(DiskFullError);
  ({ take } = two.store);
  other.resume();
  lines.settle();
  expect(value(two)).toBe(100_002);
});

test('damage found while others are connected is put right by one that has a good copy', () => {
  const [one, two, three] = [boxes.start(a), boxes.start(b), boxes.start(c)];
  const by = logs.writer('w');
  const texts = [1, 2, 3].map((at) => by.text('later', { at }));
  logs.give(one.store, ...texts);
  logs.give(three.store, ...texts);
  lines.join(a, c);
  lines.settle();
  logs.edit(one.world.folder, "UPDATE entries SET text = '{' WHERE seq = 2");
  lines.join(a, b);
  lines.sent.length = 0;
  expect(one.copier.page(b, { log: by.log, after: 0 })).toEqual({ entries: texts.slice(0, 1) });
  expect(boxes.askedOf('log.page')).toEqual([c]);
  lines.settle();
  expect([one, two].map(({ store }) => store.after(by.log, 0))).toEqual([texts, texts]);
});

test('what a box that left was asked for is asked of one other, not of all', () => {
  const one = boxes.start(a);
  const { log } = logs.writer('w');
  const peers = [b, c, logs.boxId('d')];
  for (const peer of peers) lines.join(a, peer);
  for (const peer of peers) one.copier.have(peer, { logs: { [log]: 1 } });
  expect(boxes.askedOf('log.page')).toEqual([b]);
  lines.cut(a, b);
  expect(boxes.askedOf('log.page')).toEqual([b, c]);
});
