import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { cardWorld } from '../../test/card-world.ts';
import { minute } from '../../test/giving-world.ts';
import { notesWorld } from '../../test/notes-world.ts';
import type { LogStore } from '../log/log-store.ts';
import { sessionLog } from '../session/session-log.ts';
import { newNotes } from './new-notes.ts';

// A log in which the sessions in here cannot be read.
const spoiled =
  (bad: ReadonlySet<unknown>) =>
  (store: LogStore): LogStore => ({
    ...store,
    values: (kind, session) => {
      if (session !== undefined && bad.has(session)) throw new TypeError('made up');
      return store.values(kind, session);
    },
  });

test('one that has only the card of a manager by now still counts as one', async () => {
  const { box, session, direct, say } = await cardWorld();
  direct(session);
  await say('go on');
  direct(null);
  const notes = { path: () => '', begin: () => {}, read: () => 'late' };
  const log = sessionLog({ box: BOX, log: box.store, now: () => 1000 }, session);
  expect(newNotes({ log: box.store, notes }, log)).toHaveLength(1);
  await say('thanks');
  expect(newNotes({ log: box.store, notes }, log)).toEqual([]);
});

test('a former Director that cannot be read holds up nobody', async () => {
  const bad = new Set<string>();
  const { boss, state, note, turn, direct, kept, pass } = await notesWorld({
    around: spoiled(bad),
  });
  state(boss);
  await turn(boss);
  await turn();
  note('first');
  await turn();
  direct(null);
  bad.add(boss);
  pass(minute);
  bad.clear();
  expect(kept()).toEqual(['first']);
});
