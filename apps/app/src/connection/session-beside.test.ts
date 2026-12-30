import { expect, test, vi } from 'vitest';

import { box, made, other, session } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { madeCommand, madeReport } from '../../test/made-beside.ts';
import { Connection } from './connection.ts';
import type { SessionFeed } from './live-session.ts';

interface Followed {
  seam: HandSeam;
  feed: SessionFeed;
  // The ids of what is beside the entries, in no order.
  beside: () => string[];
  held: () => number;
}

const start = (): Followed => {
  const seam = new HandSeam();
  const feed = new Connection(seam, { version: '3.0.0' }).follow(session);
  seam.line.hello();
  return {
    seam,
    feed,
    beside: () =>
      feed
        .now()
        .beside.map(({ kind, body }) => `${kind} ${'id' in body ? body.id : ''}`)
        .toSorted(),
    held: () => feed.now().entries.length,
  };
};

const wake = (seq: number, ...reports: string[]): string => {
  const named = reports.map((id) => ({ id }));
  const body = { id: `w${String(seq)}`, from: 'flux', what: 'wake', reports: named };
  return made({ seq, kind: 'queue', body: { ...body, mode: 'queue', status: 'given' } });
};
const stop = (id: string, stamp: number, more: object = {}): string => {
  const body = { id, to: session, name: 'session.stop', args: { turn: 't1' }, by: `app:${box}` };
  return madeCommand('command', stamp, { ...body, until: 9, ...more });
};

test('what a page has beside it is kept apart from its entries, and an older page adds to it', () => {
  const { seam, feed, beside, held } = start();
  seam.line.pageBeside([made({ seq: 5 })], [madeReport('r1'), wake(4, 'r1')], 9, true);
  expect(beside()).toEqual(['queue w4', 'report r1']);
  expect(held()).toBe(1);
  feed.loadOlder();
  seam.line.pageBeside([made({ seq: 2 })], [madeReport('r1'), madeReport('r2')]);
  expect(beside()).toEqual(['queue w4', 'report r1', 'report r2']);
  expect(held()).toBe(2);
});

test('of what comes live it keeps the reports that a wake names, and who stopped it', () => {
  const { seam, beside, held } = start();
  seam.line.page([], 0);
  seam.line.entries(madeReport('r1'), madeReport('r2'), madeReport('r3'));
  expect(beside()).toEqual([]);
  seam.line.entries(wake(1, 'r1', 'r3', 'r7'));
  expect(beside()).toEqual(['report r1', 'report r3']);
  const result = madeCommand('command.result', 31, { id: 'c1', state: 'refused' });
  seam.line.entries(stop('c1', 30), result);
  // For another session, of a kind that starts and stops nothing, and what came of those.
  seam.line.entries(
    stop('c2', 32, { to: other }),
    stop('c3', 33, { name: 'session.model' }),
    madeCommand('command.result', 34, { id: 'c2', state: 'done' }),
  );
  expect(beside()).toEqual(['command c1', 'command.result c1', 'report r1', 'report r3']);
  expect(held()).toBe(1);
});

test('a report that comes after the wake that names it is kept, whether that was live or on a page', () => {
  const { seam, feed, beside } = start();
  seam.line.pageBeside([wake(5, 'r1')], [wake(4, 'r2')], 9, true);
  feed.loadOlder();
  seam.line.pageBeside([wake(2, 'r3')], []);
  seam.line.entries(wake(10, 'r4'), madeReport('r1'), madeReport('r2'), madeReport('r3'));
  seam.line.entries(madeReport('r4'), madeReport('r5'));
  expect(beside()).toEqual(['queue w4', 'report r1', 'report r2', 'report r3', 'report r4']);
});

test('one that comes while the page is on its way is not lost, and one that is gone goes', () => {
  const { seam, beside } = start();
  seam.line.entries(madeReport('r1'), wake(3, 'r1'));
  seam.line.page([made({ seq: 2 })], 2);
  expect(beside()).toEqual(['report r1']);
  seam.line.entries(JSON.stringify({ log: `${box}.run2`, seq: 1, gone: true }));
  expect(beside()).toEqual([]);
});

test('reports that no wake names are forgotten in the end', () => {
  const { seam, beside } = start();
  seam.line.page([], 0);
  const all = Array.from({ length: 501 }, (_, at) => madeReport(`r${String(at + 1)}`));
  seam.line.entries(...all);
  seam.line.entries(wake(1, 'r1', 'r2', 'r501'));
  expect(beside()).toEqual(['report r2', 'report r501']);
});

test('once it is loaded from its end anew, only what comes with that is beside it', () => {
  vi.useFakeTimers();
  const { seam, beside } = start();
  seam.line.pageBeside([made({ seq: 1 })], [madeReport('r1')], 1);
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  vi.useRealTimers();
  seam.line.hello();
  expect(beside()).toEqual(['report r1']);
  // More than one page of new ones.
  seam.line.pageBeside([made({ seq: 90 })], [madeReport('r2')], 90, true);
  seam.line.pageBeside([made({ seq: 90 })], [madeReport('r3')], 90, true);
  expect(beside()).toEqual(['report r3']);
});
