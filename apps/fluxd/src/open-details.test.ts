import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

import { answersWorld } from '../test/answers-world.ts';
import { rounds } from '../test/rounds.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { forgetDetails } from './details/forget-details.ts';
import { openBesideLog } from './open-beside-log.ts';
import { openDetails } from './open-details.ts';

const week = 7 * 24 * 60 * 60 * 1000;

test('they are in a file of their own, cleaned from the start, and closed in the end', async () => {
  const { store, session, append, setTime } = await answersWorld();
  append({ kind: 'session.deleted', session, body: { deleted: true } });
  const now = 1_000_000 + week;
  setTime(now);
  const folder = await tempFolder();
  const said: string[] = [];
  const { details, close } = openDetails(folder, {
    store,
    now: () => now,
    warn: (sentence) => {
      said.push(sentence);
    },
  });
  const tool = { turn: 't', name: 'Bash', title: '', input: 'x' };
  details.started({ ...tool, session, id: 'a' });
  details.started({ ...tool, session: 'other', id: 'b' });
  await rounds();
  await close();
  details.started({ ...tool, session: 'other', id: 'too-late' });
  const db = new DatabaseSync(join(folder, 'details.db'));
  expect(db.prepare('SELECT id FROM tools').all()).toEqual([{ id: 'b' }]);
  db.close();
  expect(said).toEqual([]);
});

test('the file is closed only once the step that deletes is over', async () => {
  const { store } = await answersWorld();
  const { details, close } = openDetails(await tempFolder(), {
    store,
    now: () => 1_000_000,
    warn: () => {},
  });
  const tool = { turn: 't', name: 'Bash', title: '', input: 'x' };
  details.started({ ...tool, session: 'one', id: 'a' });
  const closing = close();
  expect(details.sessions()).toEqual(['one']);
  await closing;
  expect(details.sessions()).toEqual([]);
});

test('all details of one session can be deleted at once, in small steps', async () => {
  const { store } = await answersWorld();
  const options = { store, now: () => 1_000_000, warn: () => {} };
  const { details, forget, close } = openBesideLog(await tempFolder(), options);
  // The first look for old ones is over.
  await rounds();
  const tool = { turn: 't', name: 'Bash', title: '', input: 'x' };
  for (const at of Array.from({ length: 12 }).keys()) {
    details.started({ ...tool, session: 'one', id: `a${String(at)}` });
  }
  details.started({ ...tool, session: 'other', id: 'b' });
  await forget('one', () => false);
  expect(details.sessions().toSorted()).toEqual(['one', 'other']);
  let asked = 0;
  // Brought back after the first step. It is asked once before that, for the search.
  await forget('one', () => {
    asked += 1;
    return asked <= 2;
  });
  expect(details.sessions().toSorted()).toEqual(['one', 'other']);
  await forget('one', () => true);
  expect(details.sessions()).toEqual(['other']);
  await close();
});

test('details that could not be deleted are no success', async () => {
  // As with a full disk.
  const stuck = { forgetSome: () => false, sessions: () => ['one', 'other'] };
  await expect(forgetDetails(stuck, 'one', () => true)).rejects.toThrow('could not be deleted');
  await forgetDetails(stuck, 'third', () => true);
});
