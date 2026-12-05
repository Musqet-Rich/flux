import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import type { Binding } from './wake-binding.ts';
import { wakeRows } from './wake-rows.ts';

// Delivery's pacing state and its § 6 seam (create-delivery.ts): § 7's waits, one `Pace` per
// manager, the real timer, the digest flush delivery is given (routing/digest-flush.ts) and the
// managers a session going idle may have made due, and what goes under an operator hold (§ 5).

export interface Timer {
  cancel: () => void;
}

// § 6's digest flush (routing/digest-flush.ts `DigestFlush`).
export interface Flush {
  due: (manager: string) => boolean;
  agesAt: (manager: string) => number | null;
}

// What an operator hold lets go to the manager (hold/hold-gate.ts): `held`, a hold stands; `all`,
// the queued entries that may go at the paced time (every one, only § 13 relays under a send's
// hold, none under an interrupt's); `relays`, those that skip the 2-minute spacing (G28).
export interface HoldPass {
  held: boolean;
  all: readonly InboxEntry[];
  relays: readonly InboxEntry[];
}

export type HoldGate = (manager: string, queued: readonly InboxEntry[]) => HoldPass;

// When a wake may go: `gather` (the 5-second burst wait) and `due` (that and the spacing).
export interface PickTimes {
  t: number;
  gather: number;
  due: number;
  // A digest flush is due (§ 6, § 11), which starts a wake as a waking entry does.
  flushing: boolean;
}

// The entries a wake carries now (`ids`), or null with `at` when to look again; `held` when a
// hold lets nothing wake the manager, so its gather starts again when the hold ends. Relays go at
// the gather: under a send's hold alone, with no hold together with every queued entry.
export interface Pick {
  ids: string[] | null;
  at: number;
  held: boolean;
}

const waking = (entries: readonly InboxEntry[]): boolean => entries.some((e) => e.waking);
const idsOf = (entries: readonly InboxEntry[]): string[] => entries.map((e) => e.id);

const pick = (pass: HoldPass, k: PickTimes): Pick => {
  const paced = waking(pass.all) || (!pass.held && k.flushing);
  const relaying = waking(pass.relays);
  if (!paced) return { ids: null, at: k.due, held: pass.held };
  if (k.t >= k.due) return { ids: idsOf(pass.all), at: k.due, held: false };
  // With no hold, relays at the gather take every queued entry with them: one wake, not two.
  const going = pass.held ? pass.relays : pass.all;
  if (relaying && k.t >= k.gather) return { ids: idsOf(going), at: k.gather, held: false };
  return { ids: null, at: relaying ? k.gather : k.due, held: false };
};

const noHold = (_manager: string, queued: readonly InboxEntry[]): HoldPass => ({
  held: false,
  all: queued,
  relays: [],
});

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
// the router marked due as the session came to rest, may now be due in any of them (§ 6). A cycle
// in the stored tree ends the walk.
const chainAbove = (sessions: SessionStore, record: SessionRecord | null): string[] => {
  const found: string[] = [];
  let parent = record?.parent;
  while (parent !== undefined && !found.includes(parent)) {
    found.push(parent);
    parent = wakeRows.recordOf(sessions, parent)?.parent;
  }
  return found.filter((m) => wakeRows.recordOf(sessions, m)?.chain === true);
};

// A burst wait is forgotten, its timer with it.
const forget = (p: Pace): void => {
  p.firstAt = null;
  p.timer?.cancel();
  p.timer = null;
};

// A wake's send refused with the supervisor's `conflict`: another write got in first, or the
// session closed meanwhile, so the slot it took is given back.
const isConflict = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'conflict';

export const deliveryPace: {
  firstWaitMs: number;
  // The longest delay a timer takes; a longer one fires at once. A hold past it rechecks then.
  maxDelayMs: number;
  spacingMs: number;
  noFlush: Flush;
  fresh: typeof fresh;
  realSchedule: typeof realSchedule;
  chainAbove: typeof chainAbove;
  pick: typeof pick;
  noHold: HoldGate;
  forget: typeof forget;
  isConflict: typeof isConflict;
} = {
  firstWaitMs: 5000,
  maxDelayMs: 2 ** 31 - 1,
  spacingMs: 120_000,
  noFlush: { due: () => false, agesAt: () => null },
  fresh,
  realSchedule,
  chainAbove,
  pick,
  noHold,
  forget,
  isConflict,
};
