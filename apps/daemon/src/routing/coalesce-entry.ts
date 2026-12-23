import type { InboxEntry } from './inbox-entry.ts';
import { upKinds } from './up-kinds.ts';

// § 7's coalescing, pure: which of a child's `queued` entries a newer one replaces. The older
// entry's kind decides. Routine progress (`info`, an older build's `idle`) is replaced by any
// newer state entry, so a busy manager's wake stays short. What the manager owes an answer to or
// must hear of (`needs`, `blocked`, `done`, `stopped`, `crashed`) is never replaced: each stays,
// oldest first, with its own reply, until it is delivered. It goes by kind, not by `waking`: a
// storm's demotion (§ 11) makes a question digest, and it must still be read. A `restarted` or
// `context-high` entry is replaced only by a newer one of its kind; other notes neither replace
// nor are replaced. `in_flight` entries are never touched. The survivor stays waking if anything
// it replaced was, keeps § 20's flags if either had them, and carries the history and ids of what
// it replaced.

// A `stuck` or `paused` entry (ADR 0063 § 8: a managed manager's untaken wake or tripped breaker,
// gone up) is one too: each carries its own need, so two never fold into one.
const notes = new Set(['context-high', 'write.dropped', 'note', ...upKinds]);
const progress = new Set(['info', 'idle']);
const ownKind = new Set(['restarted', 'context-high']);

const replaces = (newer: string, older: string): boolean =>
  progress.has(older) ? !notes.has(newer) : ownKind.has(older) && newer === older;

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

// § 10's clocks: the most failures and the earliest arrival, of the entries that wake as the
// merged one does. So a `done` replacing progress that waited 35 minutes for its digest is not
// stuck at once, while digest entries together keep the first arrival (§ 6's flush reads it).
const clocks = (all: readonly Merging[], waking: boolean) => {
  const counted = all.filter((e) => e.waking === waking);
  return {
    failures: Math.max(...counted.map((e) => e.failures)),
    arrivedAt: new Date(Math.min(...counted.map((e) => Date.parse(e.arrivedAt)))).toISOString(),
  };
};

// `survivor` absorbing `older` (oldest first, all of them replaced).
const merge = (survivor: Merging, older: readonly InboxEntry[]): Merged => ({
  waking: [survivor, ...older].some((e) => e.waking),
  operatorPushed: survivor.operatorPushed || older.some((e) => e.operatorPushed),
  stuckExempt: survivor.stuckExempt || older.some((e) => e.stuckExempt),
  history:
    older.length === 0 ? survivor.history : [...older, survivor].map((e) => label(e)).join(' → '),
  supersedes: [...older.flatMap((e) => [...e.supersedes, e.id]), ...survivor.supersedes],
  progress: furthest([survivor, ...older]),
  ...clocks(
    [survivor, ...older],
    [survivor, ...older].some((e) => e.waking),
  ),
});

// The queued entries of `child` that a new one of `kind` replaces.
const replaced = (child: string, kind: string, queued: readonly InboxEntry[]): InboxEntry[] =>
  queued.filter((e) => e.child === child && e.state === 'queued' && replaces(kind, e.kind));

// For a child's queued entries, oldest first, some just back in `queued` or moved here: the first
// that a newer one replaces, with the next one that does; null when all of them stay.
const foldable = (
  queued: readonly InboxEntry[],
): { older: InboxEntry; newer: InboxEntry } | null => {
  for (const [i, older] of queued.entries()) {
    const newer = queued.slice(i + 1).find((e) => replaces(e.kind, older.kind));
    if (newer !== undefined) return { older, newer };
  }
  return null;
};

export const coalesceEntry: {
  merge: typeof merge;
  replaced: typeof replaced;
  foldable: typeof foldable;
} = { merge, replaced, foldable };
