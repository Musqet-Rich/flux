import { expect, test } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';
import { prWakeStore } from './pr-wake-store.ts';

// The background PR waits kept across a restart (ADR 0058 § 4), one per session and PR.

const ref = (number: number) => ({ owner: 'O', name: 'r', number });

test('keeps one wait per session and PR, the latest replacing it, each read back by deadline', () => {
  const { db } = contextTrackerHarness();
  const store = prWakeStore(db);
  store.put({
    session: 's1',
    ref: ref(7),
    until: 'checks',
    sha: 'abc1234',
    started: 1,
    deadline: 9,
  });
  store.put({ session: 's1', ref: ref(8), until: 'merged', started: 2, deadline: 5 });
  store.put({ session: 's2', ref: ref(7), until: 'review', started: 3, deadline: 4 });
  // The same PR named in another case is the same PR.
  store.put({
    session: 's1',
    ref: { ...ref(7), owner: 'o' },
    until: 'clean',
    started: 6,
    deadline: 7,
  });
  const reopened = prWakeStore(db);
  expect(reopened.of('s1')).toEqual([
    { session: 's1', ref: ref(8), until: 'merged', started: 2, deadline: 5 },
    { session: 's1', ref: { ...ref(7), owner: 'o' }, until: 'clean', started: 6, deadline: 7 },
  ]);
  expect(reopened.all().map((w) => w.session)).toEqual(['s2', 's1', 's1']);
  reopened.drop('s1', ref(8));
  expect(reopened.of('s1').map((w) => w.ref.number)).toEqual([7]);
});

test('a row this build cannot read is dropped, not run', () => {
  const { db } = contextTrackerHarness();
  db.exec(
    `INSERT INTO pr_wake (session, pr, repo, number, until, sha, started, deadline) VALUES ('s1', 'o/r#7', 'o/r', 7, 'later', NULL, 1, 2), ('s1', 'x', 'not a repo', 1, 'merged', NULL, 1, 2)`,
  );
  const store = prWakeStore(db);
  expect(store.all()).toEqual([]);
  expect(db.prepare('SELECT COUNT(*) AS n FROM pr_wake').get()).toEqual({ n: 0 });
});
