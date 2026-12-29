import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';
import type { HandApp } from '../../test/hand-app.ts';
import { person } from '../../test/people.ts';
import { logs } from '../log/test/logs.ts';

const { say, queued, titled } = drafts;

const bodiesIn = (app: HandApp): unknown[] =>
  logs.bodies(app.live('entries').flatMap(({ entries }) => entries));
const topicsIn = (app: HandApp): string[] =>
  app.frames.flatMap((one) => (one.type === 'live' ? [one.topic] : []));

test('what is written goes to every app: the entries, then the row, then the queue', async () => {
  const { session, append, greeted } = await answersWorld();
  const [app, other] = [greeted(), greeted()];
  app.parts('session.page', { session, seen: {} });
  append(queued(session, 'a'), titled(session, 'Another'));
  expect(topicsIn(app)).toEqual(['entries', 'session', 'queue']);
  expect(bodiesIn(app)).toMatchObject([{ id: 'a' }, { name: 'title' }]);
  expect(app.live('session')).toMatchObject([{ session, title: 'Another', queued: 1 }]);
  expect(app.live('queue')).toEqual([{ session, ids: ['a'] }]);
  // This one has not opened it.
  expect(topicsIn(other)).toEqual(['entries', 'session']);
});

test('nothing that apps may not see goes out', async () => {
  const { box, session, append, greeted, store } = await answersWorld();
  const small = await person();
  await box.members.add({ key: small.key, type: 'limited', name: undefined });
  const other = await person();
  await box.members.add({ key: other.key, type: 'full', name: undefined });
  const app = greeted();
  append({ kind: 'push.key', body: { public: 'p', private: 'q' } });
  const by = logs.writer(small.id);
  const at = { session, term: 1 };
  logs.give(
    store,
    // None of these is for a limited member to write, or not about this session.
    by.text('msg.agent', { turn: 't', text: 'foreign' }, at),
    by.text('setting', { name: 'send', value: 'steer' }),
    by.text('command.result', { id: 'c', state: 'done' }),
    by.text('later.kind', { a: 1 }),
  );
  // Of a kind that nobody here knows, so nobody can say what is in it.
  logs.give(store, logs.writer(other.id).text('later.kind', { a: 1 }));
  expect(bodiesIn(app)).toEqual([]);
  logs.give(store, by.text('box.info', { version: '3.0.0', features: [] }));
  expect(bodiesIn(app)).toEqual([{ version: '3.0.0', features: [] }]);
});

test('results come, and of a value only the version in force', async () => {
  const { append, greeted, session } = await answersWorld();
  const app = greeted();
  append(
    titled(session, 'One'),
    titled(session, 'Two'),
    { kind: 'command.result', body: { id: 'c', state: 'started' } },
    { kind: 'command.result', body: { id: 'c', state: 'done' } },
  );
  expect(bodiesIn(app)).toMatchObject([{ value: 'Two' }, { state: 'started' }, { state: 'done' }]);
});

test('rows can change without a new entry', async () => {
  const { box, greeted, session, store } = await answersWorld();
  const other = await person();
  await box.members.add({ key: other.key, type: 'full', name: undefined });
  const app = greeted();
  const at = { session, term: 1, time: 5_000_000 };
  logs.give(store, logs.writer(other.id).text('note', { text: 'x' }, at));
  store.met(other.id, 1_000_000 + 60_000);
  expect(topicsIn(app)).toEqual(['entries', 'session', 'session']);
});

test('what was there before the start, or came once, does not come again', async () => {
  const { box, append, greeted, session, store } = await answersWorld();
  const other = await person();
  await box.members.add({ key: other.key, type: 'full', name: undefined });
  const app = greeted();
  const by = logs.writer(other.id);
  const theirs = by.text('note', { text: 'theirs' }, { session, term: 1 });
  logs.give(store, theirs);
  append(say(session, 'ours'));
  store.take([theirs]);
  append(say(session, 'more'));
  expect(bodiesIn(app)).toMatchObject([{ text: 'theirs' }, { text: 'ours' }, { text: 'more' }]);
});

test('much at once comes in parts', async () => {
  const { append, greeted, session } = await answersWorld();
  const app = greeted();
  const text = 'x'.repeat(100_000);
  append(...Array.from({ length: 5 }, () => say(session, text)));
  expect(app.live('entries').map(({ entries }) => entries.length)).toEqual([2, 2, 1]);
});

test('the order of the queue comes when it changes, and only then', async () => {
  const { append, greeted, session } = await answersWorld();
  const app = greeted();
  append(queued(session, 'a'));
  app.parts('session.page', { session, seen: {} });
  append(say(session, 'x'));
  append(queued(session, 'a', { status: 'held' }));
  expect(app.live('queue')).toEqual([]);
  append(queued(session, 'b', { mode: 'steer' }));
  // Back to what the page said.
  append(queued(session, 'b', { status: 'given' }));
  append(queued(session, 'a', { status: 'removed' }));
  expect(app.live('queue').map(({ ids }) => ids)).toEqual([['b', 'a'], ['a'], []]);
});

test('an app that has left a session, or never opened it, hears no queue of it', async () => {
  const { append, greeted, session } = await answersWorld();
  const app = greeted();
  app.parts('session.page', { session, seen: {} });
  app.parts('session.leave', { session });
  append(queued(session, 'a'));
  expect(app.live('queue')).toEqual([]);
  // Opened again, it hears the next one.
  app.parts('session.page', { session, seen: {} });
  append(queued(session, 'b'));
  expect(app.live('queue')).toEqual([{ session, ids: ['a', 'b'] }]);
});

test('nothing goes to an app before its hello, of another candidate, or after its end', async () => {
  const { append, app, greeted, session } = await answersWorld();
  const [silent, other, gone] = [app(), app(), greeted()];
  other.hello({ rcFormat: 99 });
  other.request('sessions.list', {});
  silent.request('sessions.list', {});
  gone.gone();
  // Somebody hears it.
  const last = greeted();
  append(say(session, 'x'));
  expect(bodiesIn(last)).toHaveLength(1);
  expect([silent, other, gone].map(({ frames }) => frames.length)).toEqual([1, 1, 1]);
  expect(silent.frames).toEqual([
    { type: 'hello', version: '3.0.0', features: ['x'], clock: 1_000_000, rcFormat: 1 },
  ]);
});

test('a box is answered, and not told what is for the eye', async () => {
  const { append, app, session } = await answersWorld();
  const box = app({ type: 'full' });
  box.hello();
  append(say(session, 'x'));
  expect(box.parts('sessions.list', {})).toHaveLength(1);
  expect(topicsIn(box)).toEqual([]);
});

test('a box that joins is told once, an app that joins is not', async () => {
  const { box, greeted } = await answersWorld();
  const app = greeted();
  const [other, phone] = [await person(), await person()];
  await box.members.add({ key: phone.key, type: 'app', name: undefined });
  await box.members.add({ key: other.key, type: 'full', name: undefined });
  box.members.keep(other.id);
  expect(app.live('boxes')).toEqual([{ box: other.id, awake: false }]);
});

test('if many rows change at once, apps are cut off and ask for the list again', async () => {
  const { box, append, greeted } = await answersWorld();
  const app = greeted();
  const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
  const created = (count: number, name: string) =>
    Array.from({ length: count }, (_one, at) => ({
      kind: 'session.created' as const,
      session: `${box.id}-${name}${String(at)}`,
      body,
    }));
  append(...created(500, 'a'));
  expect(app.live('session')).toHaveLength(500);
  append(...created(501, 'b'));
  expect(app.closed()).toBe(1);
  expect(app.live('session')).toHaveLength(500);
});

test('if the apps cannot be told, they are cut off, and whoever wrote hears nothing', async () => {
  const { append, greeted, session, store, warnings } = await answersWorld();
  const app = greeted();
  const { shown } = store;
  store.shown = () => {
    throw new TypeError('secret words');
  };
  append(say(session, 'lost'));
  expect(app.closed()).toBe(1);
  expect(warnings).toEqual(['the apps could not be told what is new, and have to connect again.']);
  store.shown = shown;
  const next = greeted();
  append(say(session, 'more'));
  expect(bodiesIn(next)).toMatchObject([{ text: 'lost' }, { text: 'more' }]);
});
