import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';
import { logs } from '../log/test/logs.ts';

const { say } = drafts;

// As a bad disk would.
const spoil = (file: string, word: string): void => {
  const db = new DatabaseSync(file);
  db.prepare("UPDATE entries SET text = '{' WHERE instr(text, ?) > 0").run(word);
  db.close();
};

test('a page goes without what the disk has damaged, and the app stays connected', async () => {
  const { file, session, append, greeted, warnings } = await answersWorld();
  append(say(session, 'one'), say(session, 'two'), say(session, 'three'));
  const app = greeted();
  spoil(file, 'two');
  const pages = app.parts('session.page', { session, seen: {} });
  const bodies = logs.bodies(pages.flatMap(({ entries }) => entries));
  expect(bodies.slice(-2)).toMatchObject([{ text: 'one' }, { text: 'three' }]);
  expect(app.closed()).toBe(0);
  expect(warnings).toEqual([]);
});

test('if one is damaged before the apps are told of it, the others go out once', async () => {
  const { file, session, append, greeted, store, warnings } = await answersWorld();
  const app = greeted();
  const { shown } = store;
  store.shown = (log, seq) => {
    store.shown = shown;
    spoil(file, 'two');
    return shown(log, seq);
  };
  append(say(session, 'one'), say(session, 'two'), say(session, 'three'));
  const bodies = logs.bodies(app.live('entries').flatMap(({ entries }) => entries));
  expect(bodies).toMatchObject([{ text: 'one' }, { text: 'three' }]);
  expect(warnings).toEqual([]);
  append(say(session, 'four'));
  expect(app.live('entries').at(-1)?.entries).toHaveLength(1);
});
