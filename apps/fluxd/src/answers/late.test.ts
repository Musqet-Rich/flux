// @full-writes
import { expect, test } from 'vitest';

import type { AnswersWorld } from '../../test/answers-world.ts';
import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';
import type { HandApp } from '../../test/hand-app.ts';
import type { Person } from '../../test/people.ts';
import { person } from '../../test/people.ts';
import { spoil } from '../../test/spoil.ts';
import { logs } from '../log/test/logs.ts';

// Entries that count, or can be read, only long after those behind them were told of.

const { say } = drafts;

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
  // Only what it has open.
  expect(told(elsewhere)).toEqual([setting, expect.stringContaining('box.info')]);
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

test('the pages of a box that joined go one part after the other, and to who has them open', async () => {
  const world = await answersWorld();
  const { box, session, append, app } = world;
  const other = `${box.id}-other`;
  const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
  append({ kind: 'session.created', session: other, body });
  const long = 'long '.repeat(40_000);
  append(...[1, 2, 3, 4].flatMap((at) => [session, other].map((of) => say(of, `${long}${at}`))));
  const here = app({ isHeld: true });
  here.hello();
  const settle = (): void => {
    for (const _ of Array.from({ length: 20 })) here.left();
  };
  for (const of of [session, other]) here.request('session.page', { session: of, seen: {} });
  settle();
  const before = here.frames.length;
  await join(world, await person());
  const pages = (): string[] => told(here).filter((text) => text.includes(long));
  // The rest waits until this has left.
  const first = pages().length;
  expect(first).toBeLessThan(4);
  settle();
  expect(pages()).toHaveLength(8);
  expect(here.frames.length).toBeGreaterThan(before + 4);
});

test('a page that is on its way when a box joins is followed by a newer one', async () => {
  const world = await answersWorld();
  const { session, append, app, store } = world;
  append(say(session, 'ours'));
  const other = await person();
  const note = logs.writer(other.id).text('note', { text: 'theirs' }, { session, term: 1 });
  logs.give(store, note);
  const here = app({ isHeld: true });
  here.hello();
  const long = 'long '.repeat(40_000);
  append(...[1, 2, 3, 4, 5, 6].map((at) => say(session, `${long}${String(at)}`)));
  here.request('session.page', { session, seen: {} });
  await join(world, other);
  for (const _ of Array.from({ length: 20 })) here.left();
  expect(told(here)).toContain(note);
});
