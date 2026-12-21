import { DatabaseSync } from 'node:sqlite';
import { expect, test, vi } from 'vitest';

import { prPollerBaseline } from './pr-poller-baseline.ts';
import { prWatchChanges } from './pr-watch-changes.ts';
import { prWatchStore } from './pr-watch-store.ts';

// The watch list's store tells the tree rows when a subscription starts or ends (ADR 0063 § 7):
// once per synchronous run, never for a baseline written again, and a `changed` that throws
// fails no store call.

const setup = (changed: () => void) => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  db.exec(
    'CREATE TABLE pr_watch (session TEXT NOT NULL, pr TEXT NOT NULL, repo TEXT NOT NULL, number INTEGER NOT NULL, baseline TEXT NOT NULL, asked TEXT, PRIMARY KEY (session, pr))',
  );
  return prWatchChanges.wrap(prWatchStore(db), changed);
};

const base = prPollerBaseline.empty();
const ref = (number: number) => ({ owner: 'Acme', name: 'flux', number });

test('a run of subscriptions made or ended is told once, after it', async () => {
  const changed = vi.fn<() => undefined>();
  const store = setup(changed);
  store.put('s1', ref(1), base, null);
  store.put('s1', ref(2), base, null);
  expect(changed).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(changed).toHaveBeenCalledTimes(1);
  store.drop('s1', ref(1));
  store.drop('s1', ref(2));
  await Promise.resolve();
  expect(changed).toHaveBeenCalledTimes(2);
});

test('a baseline written again, or a drop of no row, is no change', async () => {
  const changed = vi.fn<() => undefined>();
  const store = setup(changed);
  store.put('s1', ref(1), base, null);
  await Promise.resolve();
  store.put('s1', ref(1), { ...base, headSha: 'h2' }, null);
  store.drop('s2', ref(1));
  await Promise.resolve();
  expect(changed).toHaveBeenCalledTimes(1);
});

test('a `changed` that throws is logged and fails no store call', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const store = setup(() => {
    throw new Error('tree gone');
  });
  store.put('s1', ref(1), base, null);
  await Promise.resolve();
  expect(store.all()).toHaveLength(1);
  expect(logged).toHaveBeenCalledWith(expect.stringContaining('tree gone'));
  logged.mockRestore();
});
