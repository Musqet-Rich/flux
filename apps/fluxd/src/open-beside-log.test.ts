// @full-writes
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { expect, onTestFinished, test } from 'vitest';

import type { SearchWorld } from '../test/search-world.ts';
import { searchWorld, sessionOf } from '../test/search-world.ts';
import type { BesideLog } from './open-beside-log.ts';
import { openBesideLog } from './open-beside-log.ts';
import { WordsLeftError } from './search/words-left-error.ts';

const [one, two] = [sessionOf('one'), sessionOf('two')];
const week = 7 * 24 * 60 * 60 * 1000;

// Two sessions whose words are in the index, and then what a box keeps beside the log, in that folder.
const twoSessions = async (): Promise<{ world: SearchWorld; beside: BesideLog }> => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.say(one, 'zebrafish');
  world.created(two, 'x');
  world.say(two, 'the relay');
  world.work();
  world.stop();
  const { folder, store } = world;
  const beside = openBesideLog(folder, { store, now: () => 1_000_000, warn: () => {} });
  onTestFinished(() => beside.close());
  const tool = { turn: 't', name: 'Bash', title: '', input: 'x' };
  beside.details.started({ ...tool, session: one, id: 'a' });
  for (const session of [one, two]) writeFileSync(beside.notes.path(session), 'x');
  return { world, beside };
};

test('the words of a session leave the index before the log erases it, and no others do', async () => {
  const { world, beside } = await twoSessions();
  world.deleted(one);
  world.pass(week);
  expect(world.filesWith('zebrafish')).not.toEqual([]);
  await beside.forget(one, () => true);
  expect(world.filesWith('zebrafish')).toEqual([]);
  expect(beside.details.sessions()).toEqual([]);
  expect([one, two].map((session) => existsSync(beside.notes.path(session)))).toEqual([
    false,
    true,
  ]);
  expect(world.store.erase(one)).toBe(true);
  const ask = beside.search.asker();
  // The index says that it is unfinished until it has had its first turn.
  await expect.poll(() => ask('zebrafish')).toEqual({ hits: [] });
  expect(await ask('relay')).toMatchObject({ hits: [{ session: two, text: 'the relay' }] });
});

test('the words of a session that was brought back stay', async () => {
  const { world, beside } = await twoSessions();
  await beside.forget(one, () => false);
  expect(world.filesWith('zebrafish')).not.toEqual([]);
  expect(existsSync(beside.notes.path(one))).toBe(true);
  const ask = beside.search.asker();
  await expect.poll(() => ask('zebrafish')).toMatchObject({ hits: [{ session: one }] });
});

test('words that cannot be taken out are no success, and nothing else is deleted', async () => {
  const { world, beside } = await twoSessions();
  // Neither an index nor a file that can be deleted.
  renameSync(world.path, `${world.path}-before`);
  mkdirSync(world.path);
  const error: unknown = await beside.forget(one, () => true).catch((why: unknown) => why);
  expect(error).toBeInstanceOf(WordsLeftError);
  expect(beside.details.sessions()).toEqual([one]);
});
