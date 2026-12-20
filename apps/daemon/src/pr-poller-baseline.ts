import type { PrChanged } from '@flux/protocol';

// What one session has been told about one pull request (ADR 0045 § 5): the head last seen, the
// checks verdict and the newest review told, and whether the merge or a close was told. The
// poller diffs each fetch against it and keeps it in `pr_watch`, so a daemon that comes back
// reports only what the session was not told. A PR newly watched starts from the session's log
// (`fold` over its `pr.changed` events).

export interface Baseline {
  headSha: string | null;
  // `<sha>:passed` or `<sha>:failed`, then `:<n>`, how many checks ran, when the poller told it
  // (pr-poller-diff.ts); a verdict folded from the log has no count.
  verdict: string | null;
  // `submittedAt` of the newest review told, and the author of each told at that instant, so a
  // second review in the same second is still told and a dismissal (a new state, the same author
  // and time) is not.
  reviewedAt: string | null;
  reviewedKeys: string[];
  // Merged is the end: never watched again. A closed PR can be reopened, so a close is only
  // remembered, to be logged once.
  merged: boolean;
  closed: boolean;
  // A merge conflict was told and GitHub has not called the PR mergeable since, so it is told
  // once per conflict, not once per poll (ADR 0063 § 7). A row from before it reads as false.
  conflict: boolean;
  // The next sight takes the checks verdict and a conflict it finds as standing: recorded, not
  // told, while reviews since and the end still are. An owner that asked before anything was read
  // (pr-poller-seed.ts `read`). A row from before it reads as false.
  standing: boolean;
  // The next sight only records what it sees and logs nothing: a PR from before this daemon
  // watched PRs, whose history is not news (ADR 0045 § 6).
  quiet: boolean;
}

const empty = (): Baseline => ({
  headSha: null,
  verdict: null,
  reviewedAt: null,
  reviewedKeys: [],
  merged: false,
  closed: false,
  conflict: false,
  standing: false,
  quiet: false,
});

const reviewKey = (author: string): string => author;

// The baseline after one more review is logged.
const reviewed = (base: Baseline, at: string, key: string): Baseline => {
  if (base.reviewedAt !== null && base.reviewedAt > at) return base;
  const keys = base.reviewedAt === at ? [...base.reviewedKeys, key] : [key];
  return { ...base, reviewedAt: at, reviewedKeys: keys };
};

const step = (base: Baseline, event: PrChanged): Baseline => {
  const next = { ...base, headSha: event.headSha === '' ? base.headSha : event.headSha };
  if (event.change === 'checks_passed') return { ...next, verdict: `${event.headSha}:passed` };
  if (event.change === 'checks_failed') return { ...next, verdict: `${event.headSha}:failed` };
  if (event.change === 'review') {
    const key = reviewKey(event.reviewer ?? '');
    return reviewed(next, event.reviewedAt ?? '', key);
  }
  if (event.change === 'merged') return { ...next, merged: true };
  if (event.change === 'closed') return { ...next, closed: true };
  if (event.change === 'conflict') return { ...next, conflict: true };
  return next;
};

// The session's `pr.changed` payloads for this PR, oldest first. The log never says a conflict
// was resolved, so a folded baseline takes none as standing: one still there is told again, as a
// wasted wake beats a missed one (ADR 0063 § 7).
const fold = (events: PrChanged[]): Baseline => ({
  ...events.reduce((base, event) => step(base, event), empty()),
  conflict: false,
});

export const prPollerBaseline = { empty, fold, after: step, reviewKey };
