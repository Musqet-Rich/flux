import type { PrChanged } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';

// The PR subscription (ADR 0063 § 7). A session owns every PR it published and every one it read
// through `flux_pr` (the poller's watch list, kept across a restart in `pr_watch`), and the daemon
// wakes it when one of them has news it must act on: a review, the checks on the head finishing,
// a merge conflict, a merge or a close. A new head alone does not wake: the session pushed it, or
// will hear of its checks. One poll's news about one PR is one wake, written as the `pr` source.
// A wasted turn beats a stall.

const waking = new Set([
  'review',
  'checks_passed',
  'checks_failed',
  'conflict',
  'merged',
  'closed',
]);

const shortSha = (sha: string): string => sha.slice(0, 7);

const reviewWords: Record<string, string> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes requested',
  COMMENTED: 'commented',
  DISMISSED: 'review dismissed',
};

const phrase = (c: PrChanged): string => {
  const on = c.headSha === '' ? '' : ` on ${shortSha(c.headSha)}`;
  if (c.change === 'checks_passed') return `checks passed${on}`;
  if (c.change === 'checks_failed') {
    const names = c.failedChecks ?? [];
    return `checks failed${on}${names.length > 0 ? ` (${names.join(', ')})` : ''}`;
  }
  if (c.change === 'review') {
    const state = c.reviewState ?? '';
    const words = reviewWords[state] ?? state.toLowerCase().replaceAll('_', ' ');
    const by = c.reviewer === undefined || c.reviewer === '' ? '' : ` by ${c.reviewer}`;
    return `${words}${by}`;
  }
  if (c.change === 'conflict') return 'merge conflict with its base';
  if (c.change === 'closed') return 'closed without merging';
  return c.change.replaceAll('_', ' ');
};

// The changes that wake, from what one poll logged about one PR for one owner.
const wakes = (changes: readonly PrChanged[]): PrChanged[] =>
  changes.filter((c) => waking.has(c.change));

// The wake's text, or null when nothing in `changes` wakes. All of `changes` are about one PR.
const text = (changes: readonly PrChanged[]): string | null => {
  const news = wakes(changes);
  const first = news[0];
  if (first === undefined) return null;
  const pr = `${first.repo}#${String(first.number)}`;
  const ended = news.some((c) => c.change === 'merged' || c.change === 'closed');
  const after = ended ? 'You are no longer subscribed to it.' : 'Call flux_pr for its full state.';
  return `PR ${pr} changed: ${news.map((c) => phrase(c)).join('; ')}. ${after} (${first.url})`;
};

// Writes the text to the session as the `pr` source, leaving an archived one alone; rejects
// `not_found` for one deleted.
export type PrWakeSend = (session: string, text: string) => Promise<void>;

// The poller's `told` (pr-poller.ts), sending through `connect`'s sink once the supervisors exist.
// A wake told before then, or one a deleted session cannot take, goes nowhere: the change is in
// the log either way. Any other failed send is logged.
const waker = (): {
  told: (session: string, changes: PrChanged[]) => void;
  connect: (send: PrWakeSend) => void;
} => {
  let sink: PrWakeSend | null = null;
  return {
    told: (session, changes) => {
      const wake = text(changes);
      if (wake === null || sink === null) return;
      sink(session, wake).catch((error: unknown) => {
        if (error instanceof DaemonError && error.code === 'not_found') return;
        console.error(`flux daemon: session ${session}: PR wake not sent: ${String(error)}`);
      });
    },
    connect: (send) => {
      sink = send;
    },
  };
};

export const prSubscription = { wakes, text, waker };
