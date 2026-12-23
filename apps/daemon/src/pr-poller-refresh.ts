import type { PrChanged } from '@flux/protocol';

import type { PrRef } from './pr-poller-ref.ts';

// A read of named PRs between the polls (pr-poller.ts `refresh`), for a fresh send's check (ADR
// 0063 § 13.4), and the turn-taking that keeps it from running beside a poll: two reads at once
// could apply the older answer last.

export interface PrRefresh {
  // The PRs GitHub gave no answer about this time.
  unread: PrRef[];
  // Tells the held session what the read found about its PRs, once.
  wake: () => void;
}

type Told = (session: string, changes: PrChanged[]) => void;
type Alone = <T>(read: () => Promise<T>) => Promise<T>;

// One read at a time, in the order asked; with none running, at once.
const oneAtATime = (): Alone => {
  let last: Promise<unknown> | null = null;
  return (read) => {
    const next = last === null ? read() : last.then(read);
    const ended = next
      .catch(() => null)
      .finally(() => {
        if (last === ended) last = null;
      });
    last = ended;
    return next;
  };
};

export const prPollerRefresh = (
  ask: (refs: PrRef[], told: Told) => Promise<PrRef[]>,
  told: Told,
): { alone: Alone; refresh: (refs: PrRef[], held: string) => Promise<PrRefresh> } => {
  const alone = oneAtATime();
  const refresh = async (refs: PrRef[], held: string): Promise<PrRefresh> => {
    const news: PrChanged[][] = [];
    const wake = (): void => {
      for (const changes of news.splice(0)) told(held, changes);
    };
    const sift = (session: string, changes: PrChanged[]): void => {
      if (session === held) news.push(changes);
      else told(session, changes);
    };
    try {
      return { unread: await alone(() => ask(refs, sift)), wake };
    } catch (error) {
      wake();
      throw error;
    }
  };
  return { alone, refresh };
};
