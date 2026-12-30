// @full-writes
import { rmSync, statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

import { spoil } from '../../test/spoil.ts';
import { searchWorld, sessionOf } from '../../test/search-world.ts';

const [one, two] = [sessionOf('one'), sessionOf('two')];
const week = 7 * 24 * 60 * 60 * 1000;

const inFile = (path: string, statement: string): void => {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA synchronous = OFF; ${statement}`);
  db.close();
};

test.each<[string, (path: string) => void]>([
  [
    'is damaged',
    (path) => {
      writeFileSync(path, 'x'.repeat(10_000));
    },
  ],
  [
    'is missing',
    (path) => {
      rmSync(path);
    },
  ],
  [
    'was made by another fluxd',
    (path) => {
      inFile(path, "UPDATE made SET by = 'another'");
    },
  ],
  [
    'lacks a table, which only a question meets',
    (path) => {
      inFile(path, 'DROP TABLE words_1');
    },
  ],
])('an index that %s is made anew', async (_, spoiled) => {
  const world = await searchWorld();
  world.created(one, 'relay');
  world.work();
  expect(statSync(world.path).mode % 0o1000).toBe(0o600);
  world.stop();
  spoiled(world.path);
  world.start();
  world.work();
  await world.ask('relay');
  world.work();
  expect(await world.found('relay')).toEqual(['one: relay']);
  expect(world.warnings).toEqual([]);
});

test('once a session is to be erased its words are in no file of the index', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.created(two, 'x');
  world.sayAll(
    one,
    Array.from({ length: 50 }, (_, at) => `zebrafish${String(at)} and more`),
  );
  world.say(two, 'the relay');
  world.work();
  expect(world.filesWith('zebrafish')).not.toEqual([]);
  world.deleted(one);
  world.work();
  world.pass(week);
  world.stop();
  world.start();
  world.work();
  expect(world.filesWith('zebrafish')).toEqual([]);
  expect(world.store.erase(one)).toBe(true);
  world.work();
  expect(await world.found('zebrafish')).toEqual([]);
  expect(await world.found('relay')).toEqual(['two: the relay']);
});

test('so they are if the log erased it first', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.say(one, 'zebrafish');
  world.work();
  world.deleted(one);
  world.pass(week);
  world.stop();
  world.store.erase(one);
  world.start();
  world.work();
  expect(world.filesWith('zebrafish')).toEqual([]);
});

test('a session that comes back after its words were taken out is found again', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.say(one, 'the relay');
  world.deleted(one);
  world.pass(week);
  world.work();
  expect(world.filesWith('relay')).toEqual([]);
  world.deleted(one, false);
  world.work();
  expect(await world.found('relay')).toEqual(['one: the relay']);
});

test('an index that is made anew does not keep the words of sessions that are to be erased', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.say(one, 'zebrafish');
  world.deleted(one);
  world.created(two, 'x');
  world.say(two, 'the relay');
  world.deleted(two);
  world.pass(week);
  world.work();
  expect(world.filesWith('zebrafish')).toEqual([]);
  world.deleted(two, false);
  world.work();
  expect(await world.found('relay')).toEqual(['two: the relay']);
  expect(world.filesWith('zebrafish')).toEqual([]);
});

test('an entry that was damaged is found once it is good again', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.say(one, 'the relay');
  world.say(one, 'another relay');
  const good = spoil({ file: `${world.folder}/log.db` }, 'the relay');
  world.work();
  expect(await world.found('relay')).toEqual(['one: another relay']);
  expect(world.store.take(good)).toEqual(['taken']);
  expect(await world.found('relay')).toHaveLength(2);
});
