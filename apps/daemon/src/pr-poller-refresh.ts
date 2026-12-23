import type { PrChanged } from '@flux/protocol';

import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';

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

// The reads asked for while another is out, made as one, so a broadcast of fresh sends waits for one
// answer rather than for a queue of them.
interface Batch {
  refs: Map<string, PrRef>;
  // Each held session's news, kept from it until its caller wakes it.
  news: Map<string, PrChanged[][]>;
  // Settles with the PRs GitHub gave no answer about.
  read: Promise<PrRef[]>;
}

export const prPollerRefresh = (
  ask: (refs: PrRef[], told: Told) => Promise<PrRef[]>,
  told: Told,
): { alone: Alone; refresh: (refs: PrRef[], held: string) => Promise<PrRefresh> } => {
  const alone = oneAtATime();
  let waiting: Batch | null = null;
  const begin = (batch: Batch): Promise<PrRef[]> => {
    // Under way, it takes no more: the next caller starts another.
    if (waiting === batch) waiting = null;
    return ask([...batch.refs.values()], (session, changes) => {
      const news = batch.news.get(session);
      if (news === undefined) told(session, changes);
      else news.push(changes);
    });
  };
  const join = (refs: PrRef[], held: string): Batch => {
    const batch = waiting ?? { refs: new Map(), news: new Map(), read: Promise.resolve([]) };
    for (const ref of refs) batch.refs.set(prPollerRef.key(ref), ref);
    if (!batch.news.has(held)) batch.news.set(held, []);
    if (waiting === null) {
      waiting = batch;
      batch.read = alone(() => begin(batch));
    }
    return batch;
  };
  const refresh = async (refs: PrRef[], held: string): Promise<PrRefresh> => {
    const batch = join(refs, held);
    const wake = (): void => {
      for (const changes of batch.news.get(held)?.splice(0) ?? []) told(held, changes);
    };
    try {
      const unread = new Set((await batch.read).map((ref) => prPollerRef.key(ref)));
      return { unread: refs.filter((ref) => unread.has(prPollerRef.key(ref))), wake };
    } catch (error) {
      wake();
      throw error;
    }
  };
  return { alone, refresh };
};
