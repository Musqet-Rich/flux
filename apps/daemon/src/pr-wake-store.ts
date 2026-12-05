import { guards } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import type { PrUntil } from './pr-wait-since.ts';

// The sessions' background PR waits (ADR 0058 § 4), in `pr_wake`: one row per session and PR,
// holding the wait's `until` and `sha`, when it began and its deadline (epoch ms), so a daemon
// restart runs each again (create-pr-wakes.ts). A row is there exactly while the wait is pending:
// the router reads it as the session waiting on a PR (§ 5) and the tree row as its chip (§ 6).

export interface PrWake {
  session: string;
  ref: PrRef;
  until: PrUntil;
  sha?: string;
  started: number;
  deadline: number;
}

export interface PrWakeStore {
  // Adds the wait, or replaces the session's one on the same PR (§ 2, the latest wins).
  put: (wake: PrWake) => void;
  drop: (session: string, ref: PrRef) => void;
  all: () => PrWake[];
  // The session's pending waits, the earliest deadline first.
  of: (session: string) => PrWake[];
}

const { isInteger, isOneOf, isString } = guards;

const untils: readonly PrUntil[] = ['checks', 'review', 'clean', 'merged', 'change'];

// A row this build cannot read (hand-edited, or from a later shape) is none: it is dropped, so it
// neither runs nor keeps the session waiting.
const rowOf = (row: Record<string, unknown>): PrWake | null => {
  const ref = prPollerRef.parse(String(row['repo']), Number(row['number']));
  const { until, sha, started, deadline } = row;
  if (ref === null || !isOneOf(until, untils)) return null;
  if (!isInteger(started) || !isInteger(deadline)) return null;
  const named = isString(sha) ? { sha } : {};
  return { session: String(row['session']), ref, until, ...named, started, deadline };
};

const columns = 'session, pr, repo, number, until, sha, started, deadline';

export const prWakeStore = (db: DatabaseSync): PrWakeStore => {
  const put = db.prepare(
    `INSERT INTO pr_wake (${columns}) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (session, pr) DO UPDATE SET repo = excluded.repo, number = excluded.number, until = excluded.until, sha = excluded.sha, started = excluded.started, deadline = excluded.deadline`,
  );
  const drop = db.prepare('DELETE FROM pr_wake WHERE session = ? AND pr = ?');
  const all = db.prepare(`SELECT ${columns} FROM pr_wake ORDER BY deadline, rowid`);
  const of = db.prepare(
    `SELECT ${columns} FROM pr_wake WHERE session = ? ORDER BY deadline, rowid`,
  );
  const read = (rows: Record<string, unknown>[]): PrWake[] =>
    rows.flatMap((row) => {
      const wake = rowOf(row);
      if (wake === null) drop.run(String(row['session']), String(row['pr']));
      return wake === null ? [] : [wake];
    });
  return {
    put: (w) => {
      const repo = prPollerRef.repoOf(w.ref);
      const key = prPollerRef.key(w.ref);
      put.run(w.session, key, repo, w.ref.number, w.until, w.sha ?? null, w.started, w.deadline);
    },
    drop: (session, ref) => {
      drop.run(session, prPollerRef.key(ref));
    },
    all: () => read(all.all()),
    of: (session) => read(of.all(session)),
  };
};
