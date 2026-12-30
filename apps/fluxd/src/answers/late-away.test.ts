// @full-writes
import { expect, test } from 'vitest';

import type { AnswersWorld } from '../../test/answers-world.ts';
import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';
import type { FollowingApp } from '../../test/following-app.ts';
import { followingApp } from '../../test/following-app.ts';
import type { HandApp } from '../../test/hand-app.ts';
import { person } from '../../test/people.ts';
import { spoil } from '../../test/spoil.ts';
import { logs } from '../log/test/logs.ts';

// Apps that were not there when an entry was put right, or were cut off for it.

const { say } = drafts;

// A session whose second word is damaged, beside so many others, and an app that has it open.
const damaged = async (
  others = 0,
): Promise<{ world: AnswersWorld; good: string[]; app: FollowingApp; words: () => unknown[] }> => {
  const world = await answersWorld();
  const { box, session, append, store } = world;
  const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
  append(
    ...Array.from({ length: others }, (_, at) => ({
      kind: 'session.created' as const,
      session: `${box.id}-s${String(at)}`,
      body,
    })),
    ...['one', 'two', 'three'].map((word) => say(session, word)),
  );
  const good = spoil(world, 'two');
  store.page({ session, seen: {} });
  const app = followingApp(session, () => world.app());
  app.connect();
  const words = (): unknown[] =>
    app
      .view()
      .entries.filter(({ kind }) => kind === 'msg.agent')
      .map((one) => (one.body as { text: string }).text);
  expect(words()).toEqual(['one', 'three']);
  return { world, good, app, words };
};

test.each([10, 520])(
  'an entry put right reaches an app beside %i other sessions, at the latest when it comes back',
  async (others) => {
    const { world, good, app, words } = await damaged(others);
    world.store.take(good);
    app.lost();
    app.connect();
    expect(words()).toEqual(['one', 'two', 'three']);
    expect(app.view().state).toBe('ready');
  },
  30_000,
);

test('an app that was away meanwhile loads the session afresh, once for each return', async () => {
  const { world, good, app, words } = await damaged();
  app.lost();
  world.store.take(good);
  const before = app.asked();
  app.connect();
  expect(words()).toEqual(['one', 'two', 'three']);
  // For what is newer, and then for the end of it.
  expect(app.asked()).toBe(before + 2);
  world.append(say(world.session, 'four'));
  app.read();
  expect(words()).toEqual(['one', 'two', 'three', 'four']);
  expect(app.asked()).toBe(before + 2);
});

test('what a box wrote before it joined comes to an app that was away meanwhile', async () => {
  const { world, app } = await damaged();
  const { box, session, store } = world;
  const other = await person();
  const note = logs.writer(other.id).text('note', { text: 'theirs' }, { session, term: 1 });
  logs.give(store, note);
  app.lost();
  app.connect();
  app.lost();
  await box.members.add({ key: other.key, type: 'full', name: undefined });
  app.connect();
  expect(app.view().entries.map(({ kind }) => kind)).toContain('note');
});

test('a line that breaks between the pages of a box that joined costs an app nothing', async () => {
  const world = await answersWorld();
  const { box, session, append, store } = world;
  append(say(session, 'ours'));
  const other = await person();
  const by = logs.writer(other.id);
  const note = (text: string): string => by.text('note', { text }, { session, term: 1 });
  const long = 'x'.repeat(180_000);
  logs.give(store, ...Array.from({ length: 6 }, () => note(long)));
  const lines: HandApp[] = [];
  const app = followingApp(session, () => {
    const line = world.app({ isHeld: true });
    lines.push(line);
    return line;
  });
  const settle = (): void => {
    for (const _ of Array.from({ length: 20 })) {
      lines.at(-1)?.left();
      app.read();
    }
  };
  const notes = (): number => app.view().entries.filter(({ kind }) => kind === 'note').length;
  app.connect();
  settle();
  expect(notes()).toBe(0);
  await box.members.add({ key: other.key, type: 'full', name: undefined });
  // It overtakes the parts of the page that still wait.
  logs.give(store, note('new'));
  app.read();
  expect(notes()).toBeLessThan(7);
  app.lost();
  app.connect();
  settle();
  expect(notes()).toBe(7);
});

test('it is told to do so until it has, and not again on that line', async () => {
  const { world, good } = await damaged();
  const { session, store, greeted } = world;
  const { seen } = store.page({ session, seen: {} }) as { seen: Record<string, number> };
  store.take(good);
  const here = greeted();
  const newer = { session, seen, newer: true };
  const again = { entries: [], seen, older: true, queue: [], beside: [] };
  // The first answer may be lost to the app, as when it gave up waiting for it.
  expect(here.parts('session.page', newer)).toEqual([again]);
  expect(here.parts('session.page', newer)).toEqual([again]);
  here.parts('session.page', { session, seen: {} });
  expect(here.parts('session.page', newer)).toMatchObject([{ entries: [], older: false }]);
  here.parts('session.leave', { session });
  expect(here.parts('session.page', newer)).toEqual([again]);
});

test('a session in which nothing was late goes on from what was seen', async () => {
  const { world, good } = await damaged();
  const { box, append, store, greeted } = world;
  const session = `${box.id}-other`;
  const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
  append({ kind: 'session.created', session, body });
  store.take(good);
  const page = greeted().parts('session.page', { session, seen: {}, newer: true });
  expect(page).toMatchObject([{ older: false }]);
});

test('if telling of it goes wrong, all sessions are loaded afresh', async () => {
  const { world, good } = await damaged();
  const { session, store, greeted } = world;
  const { shown } = store;
  store.shown = () => {
    throw new TypeError('no');
  };
  store.take(good);
  store.shown = shown;
  const page = greeted().parts('session.page', { session, seen: {}, newer: true });
  expect(page).toMatchObject([{ entries: [], older: true }]);
});
