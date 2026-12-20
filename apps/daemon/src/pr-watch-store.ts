import { guards } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import type { Baseline } from './pr-poller-baseline.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';

// The poller's watch list kept across a restart (ADR 0045 § 5), in `pr_watch`: one row per
// watched PR and owning session, holding that owner's baseline (what its log has been told, and
// what a quiet first sight recorded without telling), and, for an owner that only asked about the
// PR through the Flux PR tools, when it last asked (`asked`; NULL for one that published it, and
// for every row from before the column). A row goes when its owner leaves the PR.
// `seeded` marks the box's first start of a poller, which builds the list from the logs once.

export interface PrWatchRow {
  session: string;
  ref: PrRef;
  baseline: Baseline;
  // ISO time an owner that only asked about the PR last asked; null for one that published it.
  asked: string | null;
}

export interface PrWatchStore {
  seeded: () => boolean;
  markSeeded: () => void;
  all: () => PrWatchRow[];
  put: (session: string, ref: PrRef, baseline: Baseline, asked: string | null) => void;
  drop: (session: string, ref: PrRef) => void;
}

const { isRecord, isString, isArrayOf } = guards;

const nullableString = (v: unknown): v is string | null => v === null || isString(v);

// `conflict` and `standing` came later (ADR 0063 § 7): a row without them reads as false.
type Stored = Omit<Baseline, 'conflict' | 'standing'> & { conflict?: boolean; standing?: boolean };

const optionalBoolean = (v: unknown): boolean => v === undefined || typeof v === 'boolean';

const isBaseline = (v: unknown): v is Stored =>
  isRecord(v) &&
  nullableString(v['headSha']) &&
  nullableString(v['verdict']) &&
  nullableString(v['reviewedAt']) &&
  isArrayOf(v['reviewedKeys'], isString) &&
  typeof v['merged'] === 'boolean' &&
  typeof v['closed'] === 'boolean' &&
  typeof v['quiet'] === 'boolean' &&
  optionalBoolean(v['conflict']) &&
  optionalBoolean(v['standing']);

// A row this build cannot read (hand-edited, or from a later shape) is dropped: the PR is watched
// again when its session publishes it or asks about it.
const rowOf = (row: Record<string, unknown>): PrWatchRow[] => {
  const ref = prPollerRef.parse(String(row['repo']), Number(row['number']));
  let baseline: unknown;
  try {
    baseline = JSON.parse(String(row['baseline']));
  } catch {
    return [];
  }
  const asked = isString(row['asked']) ? row['asked'] : null;
  return ref !== null && isBaseline(baseline)
    ? [
        {
          session: String(row['session']),
          ref,
          baseline: {
            ...baseline,
            conflict: baseline.conflict === true,
            standing: baseline.standing === true,
          },
          asked,
        },
      ]
    : [];
};

const seedKey = 'pr_poller_seeded';

export const prWatchStore = (db: DatabaseSync): PrWatchStore => {
  const seeded = db.prepare('SELECT 1 FROM settings WHERE key = ?');
  const mark = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  const all = db.prepare(
    'SELECT session, pr, repo, number, baseline, asked FROM pr_watch ORDER BY rowid',
  );
  const put = db.prepare(
    'INSERT INTO pr_watch (session, pr, repo, number, baseline, asked) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (session, pr) DO UPDATE SET baseline = excluded.baseline, asked = excluded.asked',
  );
  const drop = db.prepare('DELETE FROM pr_watch WHERE session = ? AND pr = ?');
  return {
    seeded: () => seeded.get(seedKey) !== undefined,
    markSeeded: () => {
      mark.run(seedKey, new Date().toISOString());
    },
    all: () =>
      all.all().flatMap((row) => {
        const read = rowOf(row);
        if (read.length === 0) drop.run(String(row['session']), String(row['pr']));
        return read;
      }),
    put: (session, ref, baseline, asked) => {
      const key = prPollerRef.key(ref);
      const repo = prPollerRef.repoOf(ref);
      put.run(session, key, repo, ref.number, JSON.stringify(baseline), asked);
    },
    drop: (session, ref) => {
      drop.run(session, prPollerRef.key(ref));
    },
  };
};
