import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

import { prPollerBaseline } from './pr-poller-baseline.ts';
import { prWatchStore } from './pr-watch-store.ts';

// The poller's watch list kept across a restart (ADR 0045 § 5), over the real schema.

const setup = () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  db.exec(
    'CREATE TABLE pr_watch (session TEXT NOT NULL, pr TEXT NOT NULL, repo TEXT NOT NULL, number INTEGER NOT NULL, baseline TEXT NOT NULL, asked TEXT, PRIMARY KEY (session, pr))',
  );
  return { db, store: prWatchStore(db) };
};

const ref = { owner: 'Acme', name: 'flux', number: 7 };

test('keeps one row per owner and PR, its latest baseline, until dropped', () => {
  const { store } = setup();
  const base = prPollerBaseline.empty();
  store.put('s1', ref, base, null);
  store.put('s2', ref, base, '2026-12-05T10:00:00.000Z');
  store.put('s1', ref, { ...base, headSha: 'h2' }, null);
  // Asking again, or publishing it, moves only `asked`.
  store.put('s2', ref, base, '2026-12-05T11:00:00.000Z');
  expect(store.all()).toEqual([
    { session: 's1', ref, baseline: { ...base, headSha: 'h2' }, asked: null },
    { session: 's2', ref, baseline: base, asked: '2026-12-05T11:00:00.000Z' },
  ]);
  store.drop('s1', { ...ref, owner: 'acme' });
  expect(store.all().map((row) => row.session)).toEqual(['s2']);
});

test('a row it cannot read is skipped and dropped', () => {
  const { db, store } = setup();
  db.exec("INSERT INTO pr_watch VALUES ('s1', 'o/r#1', 'o/r', 1, 'not json', NULL)");
  db.exec("INSERT INTO pr_watch VALUES ('s1', 'o/r#2', 'o/r', 2, '{\"headSha\":3}', NULL)");
  db.exec("INSERT INTO pr_watch VALUES ('s1', 'bad#3', 'not a repo', 3, '{}', NULL)");
  expect(store.all()).toEqual([]);
  expect(db.prepare('SELECT COUNT(*) AS n FROM pr_watch').get()?.['n']).toBe(0);
});

test('the first start is marked once', () => {
  const { store } = setup();
  expect(store.seeded()).toBe(false);
  store.markSeeded();
  store.markSeeded();
  expect(store.seeded()).toBe(true);
});

test('a row from before `asked` reads as a publisher', () => {
  const { db, store } = setup();
  const base = JSON.stringify(prPollerBaseline.empty());
  db.prepare("INSERT INTO pr_watch VALUES ('s1', 'o/r#1', 'o/r', 1, ?, NULL)").run(base);
  expect(store.all()).toMatchObject([{ session: 's1', asked: null }]);
});

test('a row from before conflicts were told reads as no conflict told (ADR 0063 § 7)', () => {
  const { db, store } = setup();
  const { conflict, ...old } = prPollerBaseline.empty();
  expect(conflict).toBe(false);
  db.prepare("INSERT INTO pr_watch VALUES ('s1', 'o/r#1', 'o/r', 1, ?, NULL)").run(
    JSON.stringify(old),
  );
  expect(store.all()).toEqual([
    {
      session: 's1',
      ref: { owner: 'o', name: 'r', number: 1 },
      baseline: prPollerBaseline.empty(),
      asked: null,
    },
  ]);
});
