import type { Pinned } from './pr-cache.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import type { PrWakeStore } from './pr-wake-store.ts';

// The PR poller's `pinned` (pr-poller.ts) from the pending background waits (ADR 0058): a session
// keeps owning a PR it waits on in the background, whenever it last asked about it. Repos match
// whatever their case, as the poller keys them. A store that will not read pins the PR: keeping an
// owner one poll too long costs a little, letting a wait end as `unwatched` costs the wait.
export const prWakePin =
  (store: Pick<PrWakeStore, 'of'>): Pinned =>
  (session, ref) => {
    const key = prPollerRef.key(ref);
    try {
      return store.of(session).some((w) => prPollerRef.key(w.ref) === key);
    } catch (error) {
      console.error(
        `flux daemon: PR poller: reading ${session}'s background waits: ${String(error)}`,
      );
      return true;
    }
  };
