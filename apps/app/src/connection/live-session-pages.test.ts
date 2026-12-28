import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, made, seen, session } from '../../test/hand-line.ts';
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

test('with more than a page of new ones it starts again at the end', () => {
  const { seam, held } = start();
  seam.line.page([made({ seq: 1 })], 1);
  reconnect(seam);
  seam.line.page([made({ seq: 80 })], 80, true);
  expect(pages(seam).at(-1)).toEqual({ session, seen: {} });
  seam.line.page([made({ seq: 79 }), made({ seq: 80 })], 80, true);
  expect(held()).toEqual([79, 80]);
});

test('older pages go in front, one at a time, until there are none', () => {
  const { seam, feed, held } = start();
  seam.line.page([made({ seq: 5 }), made({ seq: 6 })], 6, true);
  expect(feed.now().older).toBe(true);
  feed.loadOlder();
  feed.loadOlder();
  expect(pages(seam)).toHaveLength(2);
  expect(pages(seam)[1]).toEqual({
    session,
    seen: seen(6),
    before: { log: `${box}.run1`, seq: 5 },
  });
  seam.line.page([made({ seq: 3 }), made({ seq: 4 })], 6);
  expect(held()).toEqual([3, 4, 5, 6]);
  expect(feed.now().older).toBe(false);
  feed.loadOlder();
  expect(pages(seam)).toHaveLength(2);
});

test('one copied late that belongs before what is held waits for its page', () => {
  const { seam, feed, held } = start();
  seam.line.page([made({ seq: 50 })], 50, true);
  const late = made({ seq: 1, log: `${box}.run0`, stamp: 10 });
  seam.line.entries(late);
  expect(held()).toEqual([50]);
  feed.loadOlder();
  expect(pages(seam).at(-1)).toMatchObject({ before: { seq: 50 } });
  seam.line.page([late, made({ seq: 49 })], 50);
  expect(held()).toEqual([1, 49, 50]);
});

test('a box that is behind is asked again for 10 seconds, then its copy is taken', () => {
  const { seam, feed, held } = start();
  seam.line.page([made({ seq: 8 })], 8);
  reconnect(seam);
  for (let tries = 0; tries < 5; tries += 1) {
    seam.line.refuse(seam.line.last('session.page'), 'behind');
    expect(feed.now().state).toBe('catching_up');
    expect(held()).toEqual([8]);
    vi.advanceTimersByTime(2000);
  }
  expect(pages(seam)).toHaveLength(6);
  expect(pages(seam).at(-1)).toMatchObject({ seen: seen(8), newer: true });
  seam.line.refuse(seam.line.last('session.page'), 'behind');
  expect(pages(seam).at(-1)).toEqual({ session, seen: {} });
  // A box that says so even then is not asked without a pause.
  seam.line.refuse(seam.line.last('session.page'), 'behind');
  expect(pages(seam)).toHaveLength(7);
  vi.advanceTimersByTime(2000);
  seam.line.page([made({ seq: 6 })], 6);
  expect(held()).toEqual([6]);
});

test('a box that catches up in time gives the rest', () => {
  const { seam, held } = start();
  seam.line.page([made({ seq: 8 })], 8);
  reconnect(seam);
  seam.line.refuse(seam.line.last('session.page'), 'behind');
  vi.advanceTimersByTime(2000);
  seam.line.page([made({ seq: 9 })], 9);
  expect(held()).toEqual([8, 9]);
});

test('an older page from a box that is behind changes nothing, and what is held is looked at', () => {
  const { seam, feed, held } = start();
  seam.line.page([made({ seq: 8 })], 8, true);
  feed.loadOlder();
  seam.line.refuse(seam.line.last('session.page'), 'behind');
  expect(held()).toEqual([8]);
  expect(pages(seam).at(-1)).toEqual({ session, seen: seen(8), newer: true });
});

test('a break while it waits for a box that is behind ends that wait', () => {
  const { seam } = start();
  seam.line.page([made({ seq: 8 })], 8);
  reconnect(seam);
  seam.line.refuse(seam.line.last('session.page'), 'behind');
  reconnect(seam);
  vi.advanceTimersByTime(3000);
  expect(pages(seam)).toHaveLength(1);
});

test('an older page asked for before it started again at the end is not used', () => {
  const { seam, feed, held } = start();
  seam.line.page([made({ seq: 8 })], 8, true);
  feed.loadOlder();
  reconnect(seam);
  const old = seam.line.first('session.page');
  expect(old.params).toHaveProperty('before');
  seam.line.page([], 90, true);
  seam.line.page([made({ seq: 90 })], 90, true);
  seam.line.answer(old, {
    entries: [made({ seq: 7 })],
    seen: {},
    older: false,
  });
  expect(held()).toEqual([90]);
  expect(feed.now().older).toBe(true);
});

test('says while older ones are on their way, and when that did not work', () => {
  const { seam, feed, held } = start();
  seam.line.page([made({ seq: 5 })], 5, true);
  expect(feed.now()).not.toHaveProperty('olderPage');
  feed.loadOlder();
  expect(feed.now()).toMatchObject({ state: 'ready', olderPage: 'loading' });
  vi.advanceTimersByTime(15_000);
  expect(feed.now()).toMatchObject({ state: 'ready', olderPage: 'failed' });
  feed.loadOlder();
  expect(feed.now().olderPage).toBe('loading');
  seam.line.page([made({ seq: 4 })], 5);
  expect(feed.now()).not.toHaveProperty('olderPage');
  expect(held()).toEqual([4, 5]);
});

test('starting again at the end, it waits for no older ones', () => {
  const { seam, feed } = start();
  seam.line.page([made({ seq: 8 })], 8, true);
  feed.loadOlder();
  reconnect(seam);
  seam.line.page([], 90, true);
  seam.line.page([made({ seq: 90 })], 90, true);
  expect(feed.now()).not.toHaveProperty('olderPage');
});

test('a box that fell behind once more is given the full 10 seconds again', () => {
  const { seam, held } = start();
  seam.line.page([made({ seq: 8 })], 8);
  const behind = (): void => {
    reconnect(seam);
    seam.line.refuse(seam.line.last('session.page'), 'behind');
    vi.advanceTimersByTime(2000);
  };
  behind();
  seam.line.page([], 8);
  vi.advanceTimersByTime(60_000);
  behind();
  seam.line.refuse(seam.line.last('session.page'), 'behind');
  expect(held()).toEqual([8]);
  expect(pages(seam).at(-1)).toMatchObject({ seen: seen(8), newer: true });
});

test('a box that turns out to be behind on an older page: it is catching up', () => {
  const { seam, feed } = start();
  seam.line.page([made({ seq: 8 })], 8, true);
  feed.loadOlder();
  seam.line.refuse(seam.line.last('session.page'), 'behind');
  expect(feed.now().state).toBe('ready');
  seam.line.refuse(seam.line.last('session.page'), 'behind');
  expect(feed.now()).toMatchObject({ state: 'catching_up', entries: [{ seq: 8 }] });
});

test('closed while older ones are on their way, it changes no more', () => {
  const { seam, feed } = start();
  seam.line.page([made({ seq: 8 })], 8, true);
  feed.loadOlder();
  const last = feed.now();
  feed.close();
  seam.line.page([made({ seq: 7 })], 8);
  expect(feed.now()).toBe(last);
  reconnect(seam);
  expect(seam.line.asked('session.page')).toHaveLength(0);
});

test('takes no page of the end without its queue', () => {
  const { seam, feed } = start();
  seam.line.answer(seam.line.last('session.page'), { entries: [], seen: {}, older: false });
  expect(feed.now()).toMatchObject({ state: 'failed', code: 'bad_answer' });
});

test('an older page asked for before it started again at the end is not used', () => {
  const { seam, feed, held } = start();
  seam.line.page([made({ seq: 5 })], 5, true);
  feed.loadOlder();
  reconnect(seam);
  const older = seam.line.first('session.page');
  expect(older.params).toHaveProperty('before');
  seam.line.page([made({ seq: 80 })], 80, true);
  seam.line.page([made({ seq: 79 })], 80, true);
  seam.line.answer(older, { entries: [made({ seq: 4 })], seen: seen(80), older: false });
  expect(held()).toEqual([79]);
  expect(feed.now()).toMatchObject({ older: true });
  expect(feed.now()).not.toHaveProperty('olderPage');
});
