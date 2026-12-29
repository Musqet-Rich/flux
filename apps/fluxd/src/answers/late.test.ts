import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

import type { AnswersWorld } from '../../test/answers-world.ts';
import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';
import type { HandApp } from '../../test/hand-app.ts';
import type { Person } from '../../test/people.ts';
import { person } from '../../test/people.ts';
import { logs } from '../log/test/logs.ts';

// Entries that count, or can be read, only long after those behind them were told of.

const { say } = drafts;

// As a bad disk would. Gives the good ones.
const spoil = ({ file }: AnswersWorld, ...words: string[]): string[] => {
  const db = new DatabaseSync(file);
  const good = words.map((word) =>
    String(db.prepare('SELECT text FROM entries WHERE instr(text, ?) > 0').get(word)?.['text']),
  );
  for (const word of words) {
    db.prepare("UPDATE entries SET text = '{' WHERE instr(text, ?) > 0").run(word);
  }
  db.close();
  return good;
};

const told = (app: HandApp): string[] => app.live('entries').flatMap(({ entries }) => entries);

test('entries that were damaged reach an app that loaded the session without them', async () => {
  const world = await answersWorld();
  const { session, append, app, store } = world;
  append(...['one', 'two', 'three', 'four', 'five'].map((word) => say(session, word)));
  const good = spoil(world, 'two', 'four');
  const [here, silent] = [app(), app()];
  here.hello();
  const page = here.parts('session.page', { session, seen: {} });
  expect(page.flatMap(({ entries }) => entries)).toHaveLength(4);
  append(say(session, 'six'));
  expect(told(here)).toHaveLength(1);
  store.take(good);
  // Those two and nothing else, though both are far below the last.
  expect(told(here).slice(1)).toEqual(good);
  expect(told(silent)).toEqual([]);
  append(say(session, 'seven'));
  expect(told(here)).toHaveLength(4);
});

const join = async ({ box }: AnswersWorld, who: Person): Promise<void> => {
  await box.members.add({ key: who.key, type: 'full', name: undefined });
};

test('what a box wrote before it was a member reaches the apps when it is one', async () => {
  const world = await answersWorld();
  const { session, append, app, store } = world;
  append(say(session, 'ours'));
  const [here, elsewhere] = [app(), app()];
  here.hello();
  elsewhere.hello();
  here.parts('session.page', { session, seen: {} });
  const other = await person();
  const by = logs.writer(other.id);
  const setting = by.text('setting', { name: 'send', value: 'steer' });
  const note = by.text('note', { text: 'theirs' }, { session, term: 1 });
  logs.give(store, setting, note);
  expect(told(here)).toEqual([]);
  await join(world, other);
  expect(told(here)).toEqual(expect.arrayContaining([setting, note]));
  expect(told(elsewhere)).toContain(setting);
  // Another kind of change of the members brings none of it again.
  const count = told(here).length;
  world.box.members.remove(other.id);
  expect(told(here)).toHaveLength(count);
});

test('a session that no app has open is not told again', async () => {
  const world = await answersWorld();
  const { session, append, greeted } = world;
  append(say(session, 'ours'));
  const here = greeted();
  here.parts('session.page', { session, seen: {} });
  here.parts('session.leave', { session });
  await join(world, await person());
  expect(told(here).join('\n')).not.toContain('ours');
});
