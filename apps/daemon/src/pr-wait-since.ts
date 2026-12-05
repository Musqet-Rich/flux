import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { PrState } from './pr-poller-parse.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import type { Look, PrUntil } from './pr-wait-met.ts';
import { prWaitMet } from './pr-wait-met.ts';

export type { PrUntil } from './pr-wait-met.ts';

// A flux_pr_wait the tool re-issued after a daemon restart (wait-again.ts) says when the first
// began (`since`). The new daemon's first read is no baseline for it: a review or change made while
// the daemon was down would already be in it. So a `review` wait takes every review submitted
// since then as new. A `change` wait also takes as met any `pr.changed` the poller logged to the
// caller's session for this PR since then, and a `review` wait any such `review`: that includes
// what the new daemon's first poll tells of the outage against the baseline it kept (ADR 0045
// § 5), a review submitted before the first call but read only after it among them.

// The state the wait is measured against, as it was when the first call began: without the
// reviews submitted since. GitHub gives a review's time to the second, so one in the same second
// as the first call counts as since.
const before = (from: PrState, since: number): PrState => {
  const second = Math.floor(since / 1000) * 1000;
  return {
    ...from,
    reviews: from.reviews.filter((r) => r.submittedAt === '' || Date.parse(r.submittedAt) < second),
  };
};

// A `pr.changed` for this PR logged since `since` (of one `change` when named), in the caller's own
// PR history.
const logged = (history: FluxEvent[], ref: PrRef, since: number, only?: string): boolean =>
  history.some((e) => {
    if (!fluxEvent.isKnown(e) || e.type !== 'pr.changed' || Date.parse(e.ts) < since) return false;
    if (only !== undefined && e.payload.change !== only) return false;
    const changed = prPollerRef.parse(e.payload.repo, e.payload.number);
    return changed !== null && prPollerRef.key(changed) === prPollerRef.key(ref);
  });

// What a re-issued wait compares against, and whether its log already answers it.
const baseline = (
  until: PrUntil,
  from: PrState,
  since: number | undefined,
  history: () => FluxEvent[],
  ref: PrRef,
): { from: PrState; changed: boolean } => {
  if (since === undefined) return { from, changed: false };
  if (until !== 'review' && until !== 'change') return { from, changed: false };
  const only = until === 'review' ? 'review' : undefined;
  return { from: before(from, since), changed: logged(history(), ref, since, only) };
};

// prWaitMet, measured from the first call's start when the wait was re-issued.
const met = (
  look: Look,
  since: number | undefined,
  history: () => FluxEvent[],
  ref: PrRef,
): ReturnType<typeof prWaitMet> => {
  const base = baseline(look.until, look.from, since, history, ref);
  return base.changed ? 'met' : prWaitMet({ ...look, from: base.from });
};

export const prWaitSince: { baseline: typeof baseline; met: typeof met } = { baseline, met };
