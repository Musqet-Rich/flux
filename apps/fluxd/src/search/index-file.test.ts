// @full-writes
import { rmSync, statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

import { freeRoom } from '../../test/free-room.ts';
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

test('a session that is forgotten leaves the index at once, and it is not made anew', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.created(two, 'x');
  world.sayAll(
    one,
    Array.from({ length: 50 }, (_, at) => `zebrafish${String(at)} and more`),
  );
  world.say(two, 'the relay');
  world.work();
  const { ino } = statSync(world.path);
  world.deleted(one);
  world.pass(week);
  // Nothing else of the index has had its turn.
  await world.forget(one);
  expect(world.filesWith('zebrafish')).toEqual([]);
  expect(world.store.erase(one)).toBe(true);
  world.work();
  expect(await world.found('relay')).toEqual(['two: the relay']);
  expect(world.filesWith('zebrafish')).toEqual([]);
  expect(statSync(world.path).ino).toBe(ino);
});

test('what the index had not read yet of one that is forgotten is not put in later', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.say(one, 'zebrafish');
  world.work();
  world.stop();
  world.say(one, 'zebrafish again');
  world.start();
  await world.forget(one);
  world.deleted(one);
  world.pass(week);
  world.work();
  expect(world.filesWith('zebrafish')).toEqual([]);
  // It was brought back before the log erased it.
  world.deleted(one, false);
  world.work();
  expect(await world.found('zebrafish')).toHaveLength(2);
});

test('one that is brought back while it is forgotten is found again', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.sayAll(
    one,
    Array.from({ length: 100 }, (_, at) => `zebrafish${String(at)} and more`),
  );
  world.work();
  world.deleted(one);
  world.work();
  const forgetting = world.forget(one);
  world.deleted(one, false);
  world.work();
  await forgetting;
  world.work();
  expect(await world.found('zebrafish7')).toHaveLength(11);
});

test('forgetting makes a damaged index anew, without that session', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.say(one, 'zebrafish');
  world.created(two, 'x');
  world.say(two, 'the relay');
  world.work();
  world.deleted(one);
  world.pass(week);
  world.stop();
  writeFileSync(world.path, 'x'.repeat(10_000));
  world.start();
  await world.forget(one);
  world.work();
  expect(world.filesWith('zebrafish')).toEqual([]);
  expect(await world.found('relay')).toEqual(['two: the relay']);
});

test('with little room on the disk the words go all the same', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.say(one, 'zebrafish');
  world.created(two, 'the relay');
  world.work();
  freeRoom(1000);
  await world.forget(one);
  expect(world.filesWith('zebrafish')).toEqual([]);
  expect(await world.found('relay')).toEqual(['two: the relay']);
});

test('if they cannot be taken out the index goes, and is made anew once it can be', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.say(one, 'zebrafish');
  world.created(two, 'the relay');
  world.work();
  world.deleted(one);
  world.pass(week);
  // Somebody else writes to it for as long as this is open.
  const other = new DatabaseSync(world.path);
  other.exec('BEGIN IMMEDIATE');
  await world.forget(one);
  other.close();
  expect(world.filesWith('zebrafish')).toEqual([]);
  expect(world.store.erase(one)).toBe(true);
  world.work();
  expect(await world.found('relay')).toEqual(['two: the relay']);
  expect(world.filesWith('zebrafish')).toEqual([]);
});

test('forgetting stops as soon as it may not go on, and nothing is missing then', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.sayAll(
    one,
    Array.from({ length: 100 }, (_, at) => `zebrafish${String(at)} and more`),
  );
  world.work();
  let asked = 0;
  await world.forget(one, () => {
    asked += 1;
    return asked < 3;
  });
  expect(asked).toBe(3);
  world.work();
  expect(await world.found('zebrafish7')).toHaveLength(11);
});
