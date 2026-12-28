import { entry } from '@flux/protocol';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { LogWorld, Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';

let world: LogWorld;
let store: LogStore;
let by: Writer;
let texts: string[];
const reopen = (version: string): void => {
  store.close();
  store = world.open({ version });
};
const spoil = (seq: number, as = "'{'"): void => {
  logs.edit(world.folder, `UPDATE entries SET text = ${as} WHERE seq = ${seq}`);
};
beforeEach(() => {
  world = logs.world();
  store = world.open();
  by = logs.writer('a');
  texts = ['queue', 'steer', 'queue', 'steer'].map((value) =>
    by.text('setting', { name: 'send', value }),
  );
  logs.give(store, ...texts);
});
afterEach(() => {
  world.close();
});
const inForce = (): unknown => store.values('setting')[0]?.body.value;
const facts = (): unknown[] =>
  ['d_facts', 'd_in_force', 'd_damaged'].map((name) => logs.table(world.folder, name));

test('for copying, a log ends before the first damaged entry', () => {
  spoil(4);
  spoil(3);
  expect([store.whole(by.log), store.last(by.log)]).toEqual([4, 4]);
  // Noticed when it was to be sent.
  expect(store.after(by.log, 0)).toEqual(texts.slice(0, 2));
  expect([store.whole(by.log), store.last(by.log)]).toEqual([2, 4]);
  expect(store.held()).toEqual({ [by.log]: 2 });
  expect(store.after(by.log, 2)).toEqual([]);
  reopen('3.0.1');
  expect(store.odd()).toEqual({ senseless: 0, damaged: 2 });
  expect(store.held()).toEqual({ [by.log]: 2 });
});

test('one that reads well but belongs elsewhere is damaged too', () => {
  spoil(2, '(SELECT text FROM entries WHERE seq = 1)');
  expect(store.after(by.log, 0)).toEqual(texts.slice(0, 1));
  logs.edit(world.folder, `UPDATE entries SET text = replace(text, 'a___', 'b___') WHERE seq = 1`);
  expect(store.after(by.log, 0)).toEqual([]);
});

test('a good copy takes its place, and everything is as it was', () => {
  const before = facts();
  spoil(4);
  reopen('3.0.1');
  expect(inForce()).toBe('queue');
  expect(store.take(texts)).toEqual(['held', 'held', 'held', 'taken']);
  expect(inForce()).toBe('steer');
  expect(facts()).toEqual(before);
  expect(store.after(by.log, 0)).toEqual(texts);
  expect(store.take(texts)).toEqual(['held', 'held', 'held', 'held']);
});

test('a hole can take its place, and then what it said is gone', () => {
  spoil(4);
  store.after(by.log, 0);
  const hole = entry.writeHole(by.log, 4);
  expect(store.take([hole])).toEqual(['taken']);
  expect(store.after(by.log, 3)).toEqual([hole]);
  expect(inForce()).toBe('queue');
});

test('one that is not damaged is never replaced', () => {
  const other = logs.writer('a');
  expect(store.take([other.text('setting', { name: 'send', value: 'steer' })])).toEqual(['held']);
  expect(store.after(by.log, 0)).toEqual(texts);
});

test('a log whose name is damaged is not spoken of', () => {
  logs.edit(world.folder, "INSERT INTO entries VALUES ('?', 1, 'x')");
  expect(store.held()).toEqual({ [by.log]: 4 });
});
