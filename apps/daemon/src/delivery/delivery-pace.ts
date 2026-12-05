import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import type { Binding } from './wake-binding.ts';
import { wakeRows } from './wake-rows.ts';

// Delivery's pacing state and its § 6 seam (create-delivery.ts): § 7's waits, one `Pace` per
// manager, the real timer, the digest flush delivery is given (routing/digest-flush.ts) and the
// managers a session going idle may have made due.

export interface Timer {
  cancel: () => void;
}

// § 6's digest flush (routing/digest-flush.ts `DigestFlush`).
export interface Flush {
  due: (manager: string) => boolean;
  agesAt: (manager: string) => number | null;
}

export interface Pace {
  // When a waking entry (or a due flush) was first seen queued, since the last delivery.
  firstAt: number | null;
  // The last delivery's start, or the end of the last operator turn; `lastBy`, the binding of the
  // delivery that set it, until anything else does.
  lastAt: number | null;
  lastBy: Binding | null;
  operatorTurn: boolean;
  binding: Binding | null;
  timer: Timer | null;
}

const fresh = (): Pace => ({
  firstAt: null,
  lastAt: null,
  lastBy: null,
  operatorTurn: false,
  binding: null,
  timer: null,
});

const realSchedule = (run: () => void, ms: number): Timer => {
  const handle = setTimeout(run, Math.max(0, ms));
  handle.unref();
  return {
    cancel: () => {
      clearTimeout(handle);
    },
  };
};

// The `chain` managers above the session, nearest first: a batch it was in, or a progress flush
// the router marked due at its turn's end, may now be due in any of them (§ 6). A cycle in the
// stored tree ends the walk.
const chainAbove = (sessions: SessionStore, record: SessionRecord | null): string[] => {
  const found: string[] = [];
  let parent = record?.parent;
  while (parent !== undefined && !found.includes(parent)) {
    found.push(parent);
    parent = wakeRows.recordOf(sessions, parent)?.parent;
  }
  return found.filter((m) => wakeRows.recordOf(sessions, m)?.chain === true);
};

export const deliveryPace: {
  firstWaitMs: number;
  // The longest delay a timer takes; a longer one fires at once. A hold past it rechecks then.
  maxDelayMs: number;
  spacingMs: number;
  noFlush: Flush;
  fresh: typeof fresh;
  realSchedule: typeof realSchedule;
  chainAbove: typeof chainAbove;
} = {
  firstWaitMs: 5000,
  maxDelayMs: 2 ** 31 - 1,
  spacingMs: 120_000,
  noFlush: { due: () => false, agesAt: () => null },
  fresh,
  realSchedule,
  chainAbove,
};
