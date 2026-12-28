import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, made, other, session } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { Connection } from './connection.ts';
import type { SessionFeed } from './live-session.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const start = (): { seam: HandSeam; feed: SessionFeed; texts: () => unknown[] } => {
  const seam = new HandSeam();
  const feed = new Connection(seam, { version: '3.0.0' }).follow(session);
  seam.line.hello();
  return { seam, feed, texts: () => feed.now().queue.map(({ message }) => message?.text) };
};

interface Item {
  id: string;
  text?: string;
  mode?: string;
  status?: string;
}

const item = (seq: number, { id, text = id, mode = 'queue', status = 'waiting' }: Item): string =>
  made({ seq, kind: 'queue', body: { id, from: 'operator', mode, status, message: { text } } });

test('has what waits though it is older than the chat that is shown', () => {
  const { seam, feed, texts } = start();
  const queue = [item(2, { id: 'a' }), item(3, { id: 'b', status: 'held' })];
  seam.line.page([made({ seq: 60 })], 60, true, queue);
  expect(texts()).toEqual(['a', 'b']);
  // They are not in the chat, where they would hide that something before it is missing.
  expect(feed.now().entries.map(({ seq }) => seq)).toEqual([60]);
  feed.loadOlder();
  expect(seam.line.last('session.page').params).toMatchObject({
    before: { log: `${box}.run1`, seq: 60 },
  });
});

const order = (seam: HandSeam, ...ids: string[]): void => {
  seam.line.live('queue', { session, ids });
};

test('follows it live: the order is that of the box, and the texts are the newest', () => {
  const { seam, texts } = start();
  seam.line.page([], 0, false, [item(1, { id: 'a' }), item(2, { id: 'b' })]);
  seam.line.entries(item(3, { id: 'c' }));
  expect(texts()).toEqual(['a', 'b']);
  order(seam, 'a', 'b', 'c');
  seam.line.entries(item(4, { id: 'a', text: 'better' }));
  expect(texts()).toEqual(['better', 'b', 'c']);
  // Sent now it is a steer, but where it goes is for the box to say.
  seam.line.entries(item(5, { id: 'c', mode: 'steer' }));
  expect(texts()).toEqual(['better', 'b', 'c']);
  order(seam, 'c', 'a', 'b');
  expect(texts()).toEqual(['c', 'better', 'b']);
  seam.line.live('queue', { session: other, ids: [] });
  expect(texts()).toHaveLength(3);
  // Given or removed, it is gone at once.
  seam.line.entries(item(6, { id: 'c', mode: 'steer', status: 'given' }));
  expect(texts()).toEqual(['better', 'b']);
  order(seam);
  expect(texts()).toEqual([]);
  expect(seam.line.asked('session.page')).toHaveLength(1);
});

test('asks for the page again if it lacks one that the order names', () => {
  const { seam, feed, texts } = start();
  seam.line.page([made({ seq: 1 })], 1, false, [item(2, { id: 'a' })]);
  order(seam, 'missed', 'a');
  expect(feed.now().state).toBe('catching_up');
  expect(texts()).toEqual(['a']);
  expect(seam.line.asked('session.page')).toHaveLength(2);
  expect(seam.line.last('session.page').params).toMatchObject({ newer: true });
  // From before the answer, so older than it.
  order(seam, 'a');
  seam.line.page([], 3, false, [item(3, { id: 'missed' }), item(2, { id: 'a' })]);
  expect(feed.now().state).toBe('ready');
  expect(texts()).toEqual(['missed', 'a']);
  expect(seam.line.asked('session.page')).toHaveLength(2);
});

test('asks once for one it cannot read, and goes on without it', () => {
  const { seam, feed, texts } = start();
  const unread = made({ seq: 3, kind: 'queue', body: { id: 'odd', mode: 7 } });
  seam.line.page([], 1, false, [item(2, { id: 'a' })]);
  order(seam, 'odd', 'a');
  seam.line.page([], 3, false, [unread, item(2, { id: 'a' })]);
  expect(feed.now().state).toBe('ready');
  order(seam, 'a', 'odd');
  expect(feed.now().state).toBe('ready');
  expect(texts()).toEqual(['a']);
  expect(seam.line.asked('session.page')).toHaveLength(2);
  // Another one is worth a question of its own.
  order(seam, 'a', 'odd', 'new');
  expect(seam.line.asked('session.page')).toHaveLength(3);
});

const part = (...queue: string[]): object => ({ entries: [], queue, seen: {}, older: false });

test('of two entries about one message the one in force counts, not the one that came last', () => {
  const { seam, texts } = start();
  const question = seam.line.last('session.page');
  seam.line.answer(question, part(item(2, { id: 'a', text: 'old' })), true);
  seam.line.entries(item(5, { id: 'a', text: 'newest' }), item(3, { id: 'b', text: 'older' }));
  seam.line.answer(question, part(item(4, { id: 'b', text: 'in force' })));
  expect(texts()).toEqual(['newest', 'in force']);
});

test('an older version that comes late neither changes one nor brings it back', () => {
  const { seam, feed, texts } = start();
  seam.line.page([item(4, { id: 'gone', status: 'given' })], 5, false, [
    item(5, { id: 'a', text: 'new' }),
  ]);
  const { queue } = feed.now();
  seam.line.entries(item(1, { id: 'a', text: 'old' }), item(2, { id: 'gone' }));
  expect(texts()).toEqual(['new']);
  expect(feed.now().queue).toBe(queue);
  order(seam, 'gone', 'a');
  expect(texts()).toEqual(['new']);
});

test('after a break it is as the box has it then', () => {
  const { seam, texts } = start();
  seam.line.page([], 0, false, [item(1, { id: 'a' }), item(2, { id: 'b' })]);
  seam.line.events.closed();
  expect(texts()).toEqual(['a', 'b']);
  vi.advanceTimersByTime(500);
  seam.line.hello();
  seam.line.page([], 9, false, [item(2, { id: 'b' })]);
  expect(texts()).toEqual(['b']);
});

test('an order that comes while a page is on its way is older than that, and asks nothing', () => {
  const { seam, texts } = start();
  seam.line.page([], 0, false, [item(1, { id: 'a' })]);
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  seam.line.hello();
  order(seam, 'unknown');
  expect(texts()).toEqual(['a']);
  expect(seam.line.asked('session.page')).toHaveLength(1);
});
