import type { Frame } from '@flux/protocol';
import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';

const namesOf = (frames: readonly Frame[]): string[] =>
  frames.map((one) => (one.type === 'live' ? one.topic : one.type));

test('the next question is answered once the last answer has left', async () => {
  const { app, session, append } = await answersWorld();
  const slow = app({ isHeld: true });
  slow.hello();
  slow.left();
  const text = 'x'.repeat(150_000);
  append(drafts.say(session, text), drafts.say(session, text));
  slow.left();
  const count = slow.frames.length;
  const ids = [
    slow.request('session.page', { session, seen: {} }),
    slow.request('sessions.list', {}),
    slow.request('values.list', {}),
  ];
  const answered = (): unknown[] =>
    slow.frames
      .slice(count)
      .filter((one) => one.type === 'res')
      .map(({ id }) => ids.indexOf(id));
  const seen = [answered()];
  // The first of two parts, the second, and the only one of the list.
  for (let at = 0; at < 3; at += 1) {
    slow.left(1);
    seen.push(answered());
  }
  expect(seen).toEqual([[0], [0, 0], [0, 0, 1], [0, 0, 1, 2]]);
});

test('what is written while an answer waits is in it or after it', async () => {
  const { app, session, append } = await answersWorld();
  const slow = app({ isHeld: true });
  slow.hello();
  slow.request('sessions.list', {});
  slow.request('session.page', { session, seen: {} });
  append(drafts.queued(session, 'a'));
  // The page is not worked out yet, so it has the entry, and the queue is not told besides.
  slow.left();
  slow.left();
  const page = slow.frames.findLast(({ type }) => type === 'res');
  expect(page).toMatchObject({ result: { queue: [expect.any(String)] } });
  expect(slow.live('queue')).toEqual([]);
  append(drafts.queued(session, 'b'));
  expect(slow.live('queue')).toEqual([{ session, ids: ['a', 'b'] }]);
});

test('an app that asks without end is cut off, and gets nothing more', async () => {
  const { app } = await answersWorld();
  const slow = app({ isHeld: true });
  slow.hello();
  const ask = (count: number): void => {
    for (let at = 0; at < count; at += 1) slow.request('session.leave', { session: 'x' });
  };
  // One is being answered.
  ask(257);
  expect(slow.closed()).toBe(0);
  ask(1);
  expect(slow.closed()).toBe(1);
  const count = slow.frames.length;
  slow.left();
  expect(slow.frames).toHaveLength(count);
});

test('a question that goes wrong is answered as failed, and the next one is answered', async () => {
  const { greeted, store, warnings } = await answersWorld();
  const app = greeted();
  store.values = () => {
    throw new TypeError('secret words');
  };
  expect(app.refusal('sessions.list', {})).toBe('failed');
  expect(JSON.stringify(app.frames)).not.toContain('secret');
  expect(warnings).toEqual(['a question of an app could not be answered.']);
  expect(app.refusal('later.method', {})).toBe('unsupported');
});

test('an entry gets through while a full page goes to a slow app', async () => {
  const { answers, app, session, append } = await answersWorld();
  const slow = app({ isHeld: true });
  slow.hello();
  slow.left();
  append(...Array.from({ length: 12 }, () => drafts.say(session, 'x'.repeat(200_000))));
  slow.left();
  const start = slow.frames.length;
  slow.request('session.page', { session, seen: {} });
  slow.left(1);
  // The page is under way, and nothing else has left yet.
  append(drafts.queued(session, 'a'), drafts.titled(session, 'Another'));
  answers.live({ topic: 'stream', data: { session, turn: 't', at: 0, text: 'Hel' } });
  for (let at = 0; at < 20; at += 1) slow.left();
  answers.live({ topic: 'stream', data: { session, turn: 't', at: 3, text: 'lo' } });
  const names = namesOf(slow.frames.slice(start));
  // Ten parts of one entry each. The queue and what is under way come after the last.
  const parts = Array.from({ length: 8 }, () => 'res');
  const expected = ['res', 'res', 'entries', 'session', ...parts, 'stream', 'queue', 'stream'];
  expect(names).toEqual(expected);
  expect(slow.live('queue')).toEqual([{ session, ids: ['a'] }]);
});

test('a row that changes while the list goes out comes after it, once and as it is then', async () => {
  const { box, app, append } = await answersWorld();
  const slow = app({ isHeld: true });
  slow.hello();
  slow.left();
  const title = 'x'.repeat(1000);
  const body = { agent: 'claude', title, message: { text: 'x' } };
  const names = Array.from({ length: 400 }, (_one, at) => `${box.id}-more${String(at)}`);
  append(...names.map((name) => ({ kind: 'session.created' as const, session: name, body })));
  slow.left();
  const start = slow.frames.length;
  slow.request('sessions.list', {});
  const [first = ''] = names;
  append(drafts.titled(first, 'One'));
  append(drafts.titled(first, 'Two'));
  slow.left();
  // The last part is sent, and has not left yet.
  append(drafts.titled(first, 'Three'));
  const kinds = namesOf(slow.frames.slice(start));
  expect(kinds).toEqual(['res', 'entries', 'entries', 'res', 'session', 'entries', 'session']);
  expect(slow.live('session').slice(-2)).toMatchObject([{ title: 'Two' }, { title: 'Three' }]);
});

test('a page asked for again holds back the queue of its session until its last part', async () => {
  const { app, session, append } = await answersWorld();
  const slow = app({ isHeld: true });
  slow.hello();
  slow.left();
  const text = 'x'.repeat(200_000);
  append(drafts.say(session, text), drafts.say(session, text));
  slow.left();
  slow.request('session.page', { session, seen: {} });
  slow.left();
  slow.left();
  const start = slow.frames.length;
  slow.request('session.page', { session, seen: {} });
  append(drafts.queued(session, 'a'));
  slow.left();
  append(drafts.queued(session, 'b'));
  const names = namesOf(slow.frames.slice(start));
  expect(names).toEqual([
    'res',
    'entries',
    'session',
    'res',
    'queue',
    'entries',
    'session',
    'queue',
  ]);
  expect(slow.live('queue').map(({ ids }) => ids)).toEqual([['a'], ['a', 'b']]);
});

test('a page under way does not hold back the queue of another session', async () => {
  const { box, app, session, append } = await answersWorld();
  const other = `${box.id}-other`;
  const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
  append({ kind: 'session.created', session: other, body });
  const text = 'x'.repeat(200_000);
  append(drafts.say(session, text), drafts.say(session, text));
  const slow = app({ isHeld: true });
  slow.hello();
  slow.request('session.page', { session: other, seen: {} });
  slow.left();
  slow.left();
  slow.request('session.page', { session, seen: {} });
  append(drafts.queued(other, 'a'));
  expect(slow.live('queue')).toEqual([{ session: other, ids: ['a'] }]);
});

test('what goes wrong after a part has left ends the line, and nothing else', async () => {
  const { app, session, append, store, warnings } = await answersWorld();
  const slow = app({ isHeld: true });
  slow.hello();
  slow.left();
  const text = 'x'.repeat(200_000);
  append(drafts.say(session, text), drafts.say(session, text));
  slow.request('session.page', { session, seen: {} });
  store.queue = () => {
    throw new TypeError('secret words');
  };
  expect(() => {
    slow.left();
  }).not.toThrow();
  expect(slow.closed()).toBe(1);
  expect(warnings).toEqual(['an answer to an app broke off, and it has to connect again.']);
});
