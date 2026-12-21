import type { InboxEntry } from './inbox-entry.ts';
import { upKinds } from './up-kinds.ts';

// § 7's coalescing, pure. For each child a manager's inbox keeps its open asks, its notes, and
// one `queued` state entry: the newest. So a state entry supersedes the child's other queued state
// entry, and a `context-high` its other queued `context-high`; asks and other notes supersede
// nothing and are never superseded. `in_flight` entries are never touched. The survivor stays
// waking if anything it replaced was, keeps § 20's flags if either had them, the most failures
// and the earliest arrival (§ 10's clocks), and carries the history and ids of what it replaced.

// A `stuck` or `paused` entry (ADR 0063 § 8: a managed manager's untaken wake or tripped breaker,
// gone up) is one too: each carries its own need, so two never fold into one.
const notes = new Set(['context-high', 'write.dropped', 'note', ...upKinds]);

const isState = (kind: string): boolean => kind !== 'ask' && !notes.has(kind);

// Whether entries of these two kinds, for one child, coalesce. An older build's `idle` (§ 22's
// late `idle`, which ADR 0063 § 5.2 removed) is a state entry like any other.
const replaces = (a: string, b: string): boolean =>
  isState(a) ? isState(b) : a === 'context-high' && b === 'context-high';

// "done 10:20", on the box's UTC clock.
const label = (e: Merging): string =>
  e.history === '' ? `${e.kind} ${e.createdAt.slice(11, 16)}` : e.history;

// What coalescing reads of an entry, stored or about to be.
export type Merging = Pick<
  InboxEntry,
  | 'kind'
  | 'waking'
  | 'operatorPushed'
  | 'stuckExempt'
  | 'history'
  | 'supersedes'
  | 'failures'
  | 'arrivedAt'
  | 'createdAt'
  | 'progress'
>;

export interface Merged {
  waking: boolean;
  operatorPushed: boolean;
  stuckExempt: boolean;
  history: string;
  supersedes: string[];
  failures: number;
  arrivedAt: string;
  // § 6's progress flush: the furthest along of all merged, so a due flush is never lost.
  progress: InboxEntry['progress'];
}

const progressRank = { waiting: 1, due: 2 } as const;

const furthest = (all: readonly Merging[]): InboxEntry['progress'] =>
  all.reduce<InboxEntry['progress']>((best, e) => {
    if (e.progress === null) return best;
    return best === null || progressRank[e.progress] > progressRank[best] ? e.progress : best;
  }, null);

// `survivor` absorbing `older` (oldest first, all of them replaced).
const merge = (survivor: Merging, older: readonly InboxEntry[]): Merged => ({
  waking: survivor.waking || older.some((e) => e.waking),
  operatorPushed: survivor.operatorPushed || older.some((e) => e.operatorPushed),
  stuckExempt: survivor.stuckExempt || older.some((e) => e.stuckExempt),
  history:
    older.length === 0 ? survivor.history : [...older, survivor].map((e) => label(e)).join(' → '),
  supersedes: [...older.flatMap((e) => [...e.supersedes, e.id]), ...survivor.supersedes],
  failures: Math.max(survivor.failures, ...older.map((e) => e.failures)),
  progress: furthest([survivor, ...older]),
  arrivedAt: new Date(
    Math.min(Date.parse(survivor.arrivedAt), ...older.map((e) => Date.parse(e.arrivedAt))),
  ).toISOString(),
});

// The queued entries of `child` that one of `kind` replaces, or that replace it: the relation is
// symmetric, so a newer one absorbs an entry going back to `queued` the same way.
const replaced = (child: string, kind: string, queued: readonly InboxEntry[]): InboxEntry[] =>
  queued.filter((e) => e.child === child && e.state === 'queued' && replaces(kind, e.kind));

export const coalesceEntry: {
  merge: typeof merge;
  replaced: typeof replaced;
} = { merge, replaced };
