import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, made, other, seen, session } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { Connection } from './connection.ts';
import type { SessionFeed } from './live-session.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const start = (): { seam: HandSeam; feed: SessionFeed; held: () => number[] } => {
  const seam = new HandSeam();
  const feed = new Connection(seam, { version: '3.0.0' }).follow(session);
  seam.line.hello();
  return { seam, feed, held: () => feed.now().entries.map(({ seq }) => seq) };
};

const reconnect = (seam: HandSeam): void => {
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  seam.line.hello();
};

const pages = (seam: HandSeam): unknown[] =>
  seam.line.asked('session.page').map(({ params }) => params);

test('loads the end, then adds what comes live, each once and in order', () => {
  const { seam, feed, held } = start();
  expect(pages(seam)).toEqual([{ session, seen: {} }]);
  expect(feed.now()).toEqual({
    state: 'loading',
    entries: [],
    queue: [],
    beside: [],
    older: false,
    tools: [],
  });
  seam.line.page([made({ seq: 1 }), made({ seq: 2 })], 2);
  expect(feed.now().state).toBe('ready');
  seam.line.entries(made({ seq: 2 }), made({ seq: 5 }), made({ seq: 4, session: other }));
  // Copied from another box, and older than what is there.
  seam.line.entries(made({ seq: 9, log: `${box}.run0`, stamp: 3 }));
  expect(held()).toEqual([1, 2, 9, 5]);
  seam.line.entries(made({ seq: 8, log: `${box}.run0`, stamp: 0 }));
  expect(held()).toEqual([8, 1, 2, 9, 5]);
});

test('what comes live before the page is there is neither lost nor doubled', () => {
  const { seam, held } = start();
  seam.line.entries(made({ seq: 3 }));
  seam.line.entries(made({ seq: 4 }));
  expect(held()).toEqual([]);
  seam.line.page([made({ seq: 2 }), made({ seq: 3 })], 3);
  expect(held()).toEqual([2, 3, 4]);
});

test('after a break it asks for all since what it has seen, not since what came meanwhile', () => {
  const { seam, feed, held } = start();
  seam.line.page([made({ seq: 1 })], 2);
  seam.line.entries(made({ seq: 3 }));
  seam.line.events.closed();
  expect(feed.now().state).toBe('catching_up');
  expect(held()).toEqual([1, 3]);
  vi.advanceTimersByTime(500);
  seam.line.hello();
  seam.line.entries(made({ seq: 7 }));
  // The answer is slow, so it asks once more. Entry 7 must not hide that 5 is missing.
  const gaveUp = seam.line.last('session.page');
  vi.advanceTimersByTime(15_000);
  expect(pages(seam)).toEqual([
    { session, seen: seen(3), newer: true },
    { session, seen: seen(3), newer: true },
  ]);
  seam.line.answer(gaveUp, { entries: [], seen: seen(99), older: false });
  seam.line.page([made({ seq: 5 }), made({ seq: 7 })], 7);
  expect(held()).toEqual([1, 3, 5, 7]);
  expect(feed.now().state).toBe('ready');
});

test('a hole takes its entry away', () => {
  const { seam, held } = start();
  seam.line.page([made({ seq: 1 }), made({ seq: 2 })], 2);
  seam.line.entries(JSON.stringify({ log: `${box}.run1`, seq: 1, gone: true }));
  expect(held()).toEqual([2]);
});

test('one that is refused says so, and is asked for again on the next line', () => {
  const { seam, feed } = start();
  seam.line.refuse(seam.line.last('session.page'), 'not_found');
  expect(feed.now()).toMatchObject({ state: 'failed', code: 'not_found' });
  seam.line.entries(made({ seq: 1 }));
  expect(feed.now().state).toBe('failed');
  reconnect(seam);
  seam.line.page([made({ seq: 1 })], 1);
  expect(feed.now()).toMatchObject({ state: 'ready' });
  expect(feed.now().code).toBeUndefined();
  seam.line.entries(made({ seq: 2 }));
  expect(feed.now().entries).toHaveLength(2);
});

test('text streams in, is whole again after a break, and gives way to the finished piece', () => {
  const { seam, feed } = start();
  seam.line.page([], 0);
  const stream = (at: number, text: string): void => {
    seam.line.live('stream', { session, turn: 't1', at, text });
  };
  const tool = { session, turn: 't1', id: 'tool1', name: 'Read', title: 'a.ts' };
  stream(0, 'The ');
  stream(4, 'fix');
  seam.line.live('stream', { session: other, turn: 't9', at: 0, text: 'not ours' });
  seam.line.live('tool', { ...tool, session: other, state: 'running' });
  seam.line.live('tool', { ...tool, state: 'running' });
  expect(feed.now()).toMatchObject({
    writing: { turn: 't1', text: 'The fix' },
    tools: [{ id: 'tool1', state: 'running' }],
  });

  reconnect(seam);
  expect(feed.now().writing).toBeUndefined();
  expect(feed.now().tools).toEqual([]);
  seam.line.page([], 0);
  // Some was missed: nothing is better than a text with a gap.
  stream(9, 'done');
  expect(feed.now().writing).toBeUndefined();
  stream(0, 'The fix is ');
  stream(11, 'in');
  expect(feed.now().writing?.text).toBe('The fix is in');

  // Of another turn, it does not belong behind this one's text.
  seam.line.live('stream', { session, turn: 't2', at: 3, text: 'odd' });
  expect(feed.now().writing).toBeUndefined();
  stream(0, 'One');
  stream(0, 'Two');
  expect(feed.now().writing?.text).toBe('Two');

  seam.line.live('tool', { ...tool, state: 'running' });
  seam.line.live('tool', { ...tool, state: 'done' });
  seam.line.entries(made({ seq: 1 }));
  expect(feed.now()).toMatchObject({ tools: [{ state: 'done' }] });
  expect(feed.now().writing).toBeUndefined();
  const body = { turn: 't1', how: 'finished', read: [] };
  seam.line.entries(made({ seq: 2, kind: 'turn.ended', body }));
  expect(feed.now().tools).toEqual([]);
});

test('a break leaves the tools that are over, until their turn is', () => {
  const { seam, feed } = start();
  seam.line.page([], 0);
  const tool = { session, turn: 't1', name: 'Read', title: 'a.ts' };
  const ids = (): string[] => feed.now().tools.map(({ id }) => id);
  seam.line.live('tool', { ...tool, id: 'over', state: 'done' });
  seam.line.live('tool', { ...tool, id: 'runs', state: 'running' });
  reconnect(seam);
  expect(ids()).toEqual(['over']);
  seam.line.live('tool', { ...tool, id: 'runs', state: 'running' });
  seam.line.page([], 0);
  expect(ids()).toEqual(['over', 'runs']);
  // Another turn may have the same id.
  seam.line.live('tool', { ...tool, turn: 't2', id: 'over', state: 'done' });
  expect(ids()).toEqual(['over', 'runs', 'over']);
  reconnect(seam);
  const body = { turn: 't1', how: 'finished', read: [] };
  seam.line.page([made({ seq: 2, kind: 'turn.ended', body })], 2);
  expect(feed.now().tools).toMatchObject([{ turn: 't2' }]);
});

test('if so much was missed that the end of the turn may be in it, they go', () => {
  const { seam, feed } = start();
  seam.line.page([made({ seq: 1 })], 1);
  seam.line.live('tool', {
    session,
    turn: 't1',
    id: 'over',
    name: 'Read',
    title: 'a.ts',
    state: 'done',
  });
  reconnect(seam);
  seam.line.page([made({ seq: 80 })], 80, true);
  seam.line.page([made({ seq: 80 })], 80, true);
  expect(feed.now().tools).toEqual([]);
});

test('once closed it hears nothing', () => {
  const { seam, feed } = start();
  seam.line.page([made({ seq: 1 })], 1);
  const last = feed.now();
  feed.close();
  seam.line.entries(made({ seq: 2 }));
  reconnect(seam);
  expect(feed.now()).toBe(last);
  expect(seam.line.asked('session.page')).toHaveLength(0);
});

test('a break while the page is on its way leaves nothing of the old line behind', () => {
  const { seam, feed } = start();
  seam.line.live('stream', { session, turn: 't1', at: 0, text: 'half a' });
  reconnect(seam);
  expect(pages(seam)).toHaveLength(1);
  const body = { turn: 't1', how: 'finished', read: [] };
  seam.line.page([made({ seq: 1 }), made({ seq: 2, kind: 'turn.ended', body })], 2);
  expect(feed.now().writing).toBeUndefined();
});

test('one of an earlier turn that is copied late leaves the text being written alone', () => {
  const { seam, feed } = start();
  seam.line.page([], 0);
  const tool = { session, turn: 't2', id: 'tool1', name: 'Read', title: 'a.ts', state: 'running' };
  seam.line.live('tool', tool);
  seam.line.live('stream', { session, turn: 't2', at: 0, text: 'Now' });
  const log = `${box}.run0`;
  const body = { turn: 't1', how: 'finished', read: [] };
  seam.line.entries(made({ seq: 1, log }), made({ seq: 2, log, kind: 'turn.ended', body }));
  expect(feed.now()).toMatchObject({ writing: { turn: 't2', text: 'Now' }, tools: [tool] });
  seam.line.entries(made({ seq: 3, kind: 'turn.ended', body: { ...body, turn: 't2' } }));
  expect(feed.now().writing).toBeUndefined();
  expect(feed.now().tools).toEqual([]);
});

test('tells the box when it is closed, once nobody else follows the session', () => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  const feeds = [connection.follow(session), connection.follow(session), connection.follow(other)];
  seam.line.hello();
  feeds[0]?.close();
  expect(seam.line.asked('session.leave')).toHaveLength(0);
  feeds[1]?.close();
  expect(seam.line.asked('session.leave').map(({ params }) => params)).toEqual([{ session }]);
  // Without a line the box has forgotten it by itself.
  seam.line.events.closed();
  feeds[2]?.close();
  vi.advanceTimersByTime(500);
  seam.line.hello();
  expect(seam.line.asked('session.leave').map(({ params }) => params)).toEqual([{ session }]);
});

test('asks again by itself some time after a refusal, and then misses nothing', () => {
  const { seam, feed } = start();
  seam.line.refuse(seam.line.last('session.page'), 'failed');
  seam.line.entries(made({ seq: 2 }));
  vi.advanceTimersByTime(29_999);
  expect(seam.line.asked('session.page')).toHaveLength(1);
  expect(feed.now().state).toBe('failed');
  vi.advanceTimersByTime(1);
  expect(seam.line.asked('session.page')).toHaveLength(2);
  seam.line.page([made({ seq: 1 })], 1);
  expect(feed.now()).toMatchObject({ state: 'ready', entries: [{ seq: 1 }, { seq: 2 }] });
  vi.advanceTimersByTime(60_000);
  expect(seam.line.asked('session.page')).toHaveLength(2);
});
