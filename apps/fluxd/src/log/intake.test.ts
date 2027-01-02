// @full-writes
import { entry } from '@flux/protocol';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore, Taken } from './log-store.ts';
import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

const { limited } = logs;
const day = 24 * 60 * 60 * 1000;
const most = 100_000_000;
const noon = 20_000 * day + day / 2;

let world: LogWorld;
let store: LogStore;
let now = noon;
const open = (): LogStore => world.open({ now: () => now });
beforeEach(() => {
  now = noon;
  world = logs.world();
  store = open();
});
afterEach(() => {
  world.close();
});

const bring = (...texts: string[]): Taken[] => store.take(texts, undefined, limited);
const firstOf = (from: number, count: number): string[] =>
  Array.from({ length: count }, (_, at) =>
    logs.writer('limited', `run${from + at}`).text('later', {}),
  );
const counted = (): unknown => logs.table(world.folder, 'intake');
// As if it had brought this much.
const setBytes = (bytes: number): void => {
  logs.edit(world.folder, `UPDATE intake SET bytes = ${bytes}`);
};
const times = (count: number, one: Taken): Taken[] => Array.from({ length: count }, () => one);

test('of 51 new logs in a day the last is not taken, and the known ones go on', () => {
  const known = logs.writer('limited', 'known');
  expect(bring(known.text('later', {}), ...firstOf(1, 49))).toEqual(times(50, 'taken'));
  expect(store.overToday(limited)).toBeUndefined();
  const late = logs.writer('limited', 'late');
  const text = late.text('later', {});
  expect(bring(text, known.text('later', {}))).toEqual(['over', 'taken']);
  expect(store.overToday(limited)).toBe('logs');
  expect([store.last(late.log), store.last(known.log)]).toEqual([0, 2]);
  expect(bring(text, known.text('later', {}))).toEqual(['over', 'taken']);
  now += day;
  expect(store.overToday(limited)).toBeUndefined();
  expect(bring(text)).toEqual(['taken']);
});

test('the last byte of the 100 MB is taken, and nothing after it', () => {
  const by = logs.writer('limited');
  const [one, two, three] = [by.text('later', {}), by.text('later', { x: 'é' }), ''];
  bring(one);
  const size = Buffer.byteLength(two);
  expect(size).toBe(two.length + 1);
  setBytes(most - size);
  expect(bring(two)).toEqual(['taken']);
  // Bytes, and not characters.
  expect(counted()).toEqual([{ box: limited, day: 20_000, logs: 1, bytes: most }]);
  expect(store.overToday(limited)).toBeUndefined();
  const next = by.text('later', {});
  expect(bring(next, three)).toEqual(['over', 'bad_json']);
  expect(store.overToday(limited)).toBe('bytes');
  expect(bring(...firstOf(2, 1))).toEqual(['over']);
  now += day;
  expect(bring(next)).toEqual(['taken']);
});

test('one byte too many is not taken, and then neither is anything smaller', () => {
  const by = logs.writer('limited');
  bring(by.text('later', {}));
  const large = by.text('later', { filling: 'x'.repeat(1000) });
  setBytes(most - Buffer.byteLength(large) + 1);
  expect(bring(large)).toEqual(['over']);
  expect(bring(...firstOf(2, 1))).toEqual(['over']);
});

test('who has brought too many logs can still bring too many bytes', () => {
  const known = logs.writer('limited', 'known');
  bring(known.text('later', {}), ...firstOf(1, 50));
  expect(store.overToday(limited)).toBe('logs');
  setBytes(most);
  expect(bring(known.text('later', {}))).toEqual(['over']);
  expect(store.overToday(limited)).toBe('bytes');
});

test('the day is that of this box, in UTC, and a clock set back begins afresh too', () => {
  now = 20_001 * day - 1;
  const by = logs.writer('limited');
  const time = now + 9 * day;
  bring(by.text('later', {}, { time, stamp: time }));
  setBytes(most);
  const next = by.text('later', {}, { time, stamp: time });
  expect(bring(next)).toEqual(['over']);
  now += 1;
  expect(store.overToday(limited)).toBeUndefined();
  expect(bring(next)).toEqual(['taken']);
  setBytes(most);
  now -= 30 * day;
  expect(bring(by.text('later', {}))).toEqual(['taken']);
});

test('it is still counted after a start', () => {
  bring(...firstOf(1, 51));
  store.close();
  store = open();
  expect(store.overToday(limited)).toBe('logs');
});

test('what a full box brings is not counted, whoever wrote it', () => {
  expect(store.take(firstOf(1, 60))).toEqual(times(60, 'taken'));
  expect(counted).toThrow('no such table');
  bring(...firstOf(61, 51));
  expect(store.take(firstOf(111, 1))).toEqual(['taken']);
});

test('each limited member has a count of its own', () => {
  const other = logs.boxId('limited2');
  const theirs = Array.from({ length: 50 }, (_, at) =>
    logs.writer('limited2', `run${at}`).text('later', {}),
  );
  store.take(theirs.slice(0, 1), undefined, other);
  expect(bring(...firstOf(1, 51))).toEqual([...times(50, 'taken'), 'over']);
  expect(store.take(theirs.slice(1), undefined, other)).toEqual(times(49, 'taken'));
  expect([store.overToday(limited), store.overToday(other)]).toEqual(['logs', undefined]);
});

test('a hole counts as its text, and what changes nothing does not count', () => {
  const by = logs.writer('limited');
  const first = by.text('later', {});
  const hole = entry.writeHole(by.log, 2);
  bring(first, hole);
  const all = [
    {
      box: limited,
      day: 20_000,
      logs: 1,
      bytes: Buffer.byteLength(first) + Buffer.byteLength(hole),
    },
  ];
  expect(counted()).toEqual(all);
  // Held, a gap, and no entry.
  expect(bring(first, entry.writeHole(by.log, 9), '{')).toEqual(['held', 'gap', 'bad_json']);
  expect(counted()).toEqual(all);
});

test('a good copy of what the disk damaged is taken from a member that is over', () => {
  const by = logs.writer('limited');
  const text = by.text('later', {});
  bring(text, by.text('later', {}));
  setBytes(most);
  expect(bring(by.text('later', {}))).toEqual(['over']);
  const before = counted();
  logs.edit(world.folder, "UPDATE entries SET text = '{' WHERE seq = 1");
  expect(store.after(by.log, 0)).toEqual([]);
  expect(bring(text)).toEqual(['taken']);
  expect(store.whole(by.log)).toBe(2);
  expect(counted()).toEqual(before);
});
