import type { PullRequest, PullRequestTrouble, PullRequestWait } from '@flux/protocol';

import { conflictNow } from './conflict-now.ts';
import type { Look } from './pull-request-looks.ts';

// Why a wait is over.
export type WaitEnd =
  | 'merged'
  | 'closed'
  // A review asks for changes.
  | 'changes'
  // Another commit than the one that was named is the last.
  | 'moved'
  | 'conflicts'
  | 'failed'
  | 'passed'
  | 'untested'
  | 'unreadable'
  | 'over'
  | PullRequestTrouble;

// What the looks of one wait have shown so far. It is lost with fluxd, and then they begin anew.
export interface WaitMemory {
  // Of the wait that it is about.
  readonly since: number;
  // The first of the looks that showed the same, with nothing running.
  readonly calm?: { readonly as: string; readonly at: number };
  readonly hadCommit?: boolean;
  // The first look that did not have the commit.
  readonly missingAt?: number;
}

export interface Judged {
  readonly end?: WaitEnd;
  readonly memory: WaitMemory;
}

// Two looks are a minute apart. A clock is never quite even.
const apart = 55_000;

// A review that asks for changes stays until the reviewer looks again. So it counts only if it is new.
const asksAnew = (before: PullRequest, { seen, details }: Look, since: number): boolean => {
  if (seen.review !== 'changes') return false;
  const wasSeen = before.review !== undefined && before.review !== 'changes';
  return wasSeen || (details.changesAt ?? -1) >= since;
};

// All that the checks of the last commit have come to. Nothing while one of them runs.
const calmAs = ({ seen, details: { tests } }: Look): string | undefined => {
  if (seen.checks === 'running' || tests.some(({ how }) => how === 'running')) return undefined;
  const each = tests.map(({ name, how }) => `${how} ${name}`).toSorted();
  return JSON.stringify([seen.head, seen.checks, each]);
};

const isNamed = (name: string, check: string): boolean =>
  name.trim().toLowerCase() === check.trim().toLowerCase();

const endOf = (
  { seen: { checks }, details: { tests, hasMore } }: Look,
  check: string | null | undefined,
): WaitEnd | undefined => {
  if (checks === 'failed') return 'failed';
  if (checks === 'unknown') return 'unreadable';
  // One that was named may start late.
  const isThere = tests.some(({ name }) => isNamed(name, check ?? name));
  if ((check ?? null) !== null && !isThere && !hasMore) return undefined;
  return (checks ?? null) === null ? 'untested' : 'passed';
};

// What this look means for a session that waits (4-session-life, 2.1). A failed check ends nothing while
// others run: so there is one message, with the names of all that failed, and none about a check that is
// run again at that moment. While the conflicts stand that it was told of, nothing about that commit or its
// checks is news: an agent that settles nothing and waits again would have a turn each minute.
export const judgeWait = (
  before: PullRequest,
  { since, commit, check }: PullRequestWait,
  look: Look,
  known: WaitMemory,
): Judged => {
  const { seen, at } = look;
  const memory: WaitMemory = known.since === since ? known : { since };
  // Nobody asks about one that is not open, so this is said whenever it was seen.
  if (seen.state !== 'open') return { end: seen.state, memory };
  if (asksAnew(before, look, since)) return { end: 'changes', memory };
  if (at <= since) return { memory };
  if (conflictNow(before, look)?.told === true) return { memory: { since } };
  const head = (seen.head ?? '').toLowerCase();
  if ((commit ?? null) !== null && !head.startsWith(commit?.toLowerCase() ?? '')) {
    // Right after a push GitHub may not have it yet.
    const missingAt = memory.missingAt ?? at;
    const isGone = memory.hadCommit === true || at - missingAt >= apart;
    return { ...(isGone && { end: 'moved' }), memory: { ...memory, missingAt } };
  }
  const now: WaitMemory = { since, hadCommit: true };
  if (look.details.hasConflicts) return { end: 'conflicts', memory: now };
  const as = calmAs(look);
  if (as === undefined) return { memory: now };
  const calm = memory.calm?.as === as ? memory.calm : { as, at };
  const end = at - calm.at >= apart ? endOf(look, check) : undefined;
  return { ...(end && { end }), memory: { ...now, calm } };
};
