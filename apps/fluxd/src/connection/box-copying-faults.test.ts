// @full-writes
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { type CopyingBox, copyingBox } from '../../test/copying-box.ts';
import { copyingPair } from '../../test/copying-pair.ts';
import { logs } from '../log/test/logs.ts';
import { slowDrive } from '../log/test/slow-drive.ts';

// Copying while the disk of a box refuses something, for now or for good.

slowDrive();

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const isFault = expect.stringMatching(/^the log could not be read or written/u) as string;

// An entry of a box that nobody knows any more, damaged and found to be.
const damage = ({ store, world }: CopyingBox): void => {
  const gone = logs.writer('gone');
  logs.give(store, gone.text('setting', { name: 'compact-at', value: 100_001 }));
  logs.edit(world.folder, `UPDATE entries SET text = '{' WHERE log = '${gone.log}'`);
  store.after(gone.log, 0);
};

test('a disk that fails once as the clock looks is said, and looked at again a minute later', () => {
  const box = copyingBox('one', ['two']);
  box.line('two').hello();
  box.passes(DAY);
  box.disk.fails = 2;
  vi.advanceTimersByTime(MINUTE);
  vi.advanceTimersByTime(MINUTE);
  expect(box.disk.fails).toBe(0);
  expect(box.warnings).toEqual([isFault]);
  const { looks } = box.disk;
  vi.advanceTimersByTime(MINUTE);
  expect(box.disk.looks).toBeGreaterThan(looks);
  const after = box.disk.looks;
  vi.advanceTimersByTime(5 * MINUTE);
  expect(box.disk.looks).toBe(after);
  // Over, so the next time it is said again.
  box.passes(DAY);
  box.disk.fails = 1;
  vi.advanceTimersByTime(MINUTE);
  expect(box.warnings).toEqual([isFault, isFault]);
});

test('nor does it harm whoever hears of another box', () => {
  const box = copyingBox('one', ['two']);
  box.line('two').hello();
  box.disk.fails = 1;
  const known = { awake: true, last: 1, version: '3.0.0', features: ['boxes'] };
  box.others.say(logs.boxId('two'), known);
  expect(box.disk.fails).toBe(0);
  expect(box.warnings).toEqual([isFault]);
});

test('on a full disk many entries that come live are one sentence', () => {
  const { one, two, join, settle } = copyingPair();
  join();
  settle();
  two.disk.isFull = true;
  for (let at = 1; at <= 12; at += 1) {
    one.writes(at);
    settle();
  }
  expect(two.warnings).toEqual([expect.stringContaining('the disk is full')]);
  two.disk.isFull = false;
  vi.advanceTimersByTime(MINUTE);
  settle();
  expect(two.has()).toBe(100_012);
});

test('a disk that fails as a line ends does not keep the other line from being asked', () => {
  const box = copyingBox('one', ['two']);
  const [first, second] = [box.line('two'), box.line('two')];
  first.hello();
  second.hello();
  box.disk.fails = 1;
  first.ends();
  expect(box.disk.fails).toBe(0);
  expect(second.asked()).toEqual(['log.have']);
  expect([first.isOver(), second.isOver()]).toEqual([true, false]);
});

test('whoever answers on a line hears of its end, whatever goes wrong', () => {
  const box = copyingBox('one', ['two']);
  const [first, second] = [box.line('two'), box.line('two')];
  first.hello();
  second.hello();
  // The second time it is the other line that cannot be told what there is.
  box.disk.fails = 2;
  expect(() => {
    first.ends();
  }).toThrow('disk I/O error');
  expect(first.isOver()).toBe(true);
});

test('a full disk here keeps nothing from the other box', () => {
  const { one, two, join, settle } = copyingPair();
  const big = logs.writer('big');
  const long = 'w'.repeat(60_000);
  logs.give(
    one.store,
    ...Array.from({ length: 12 }, (_, at) => big.text('odd', { at, text: long })),
  );
  damage(one);
  one.disk.isFull = true;
  join();
  settle();
  expect(two.store.last(big.log)).toBe(12);
  expect(one.store.odd().lost).toBe(0);
  one.disk.isFull = false;
  vi.advanceTimersByTime(MINUTE);
  expect(one.store.odd().lost).toBe(1);
});

test('nor the answer to what there is', () => {
  const box = copyingBox('one', []);
  damage(box);
  box.disk.isFull = true;
  const line = box.line('two');
  line.hello();
  line.says({ type: 'req', id: 'q', method: 'log.have', params: { logs: {} } });
  expect(line.sent.at(-1)).toMatchObject({ id: 'q', ok: true });
});

test('once it is closed it hears of no other box', () => {
  const box = copyingBox('one', ['two', 'three']);
  box.close();
  const { looks } = box.disk;
  box.others.say(logs.boxId('two'), { awake: true, last: 1, version: '3.0.0', features: [] });
  expect(box.disk.looks).toBe(looks);
  box.removes('three');
  expect(box.disk.looks).toBe(looks);
});

test('what only a box had that is removed is given up then', async () => {
  const box = copyingBox('one', ['two']);
  damage(box);
  await Promise.resolve();
  expect(box.store.odd().lost).toBe(0);
  box.removes('two');
  expect(box.store.odd().lost).toBe(1);
});

test('a second line counts for nothing before its hello, though the first has agreed', () => {
  const box = copyingBox('one', ['two']);
  const [first, second] = [box.line('two'), box.line('two')];
  first.hello();
  const entries = [logs.writer('two').text('setting', { name: 'compact-at', value: 100_005 })];
  second.says({ type: 'live', topic: 'entries', data: { entries } });
  expect(box.has()).toBeUndefined();
  first.says({ type: 'live', topic: 'entries', data: { entries } });
  expect(box.has()).toBe(100_005);
});
