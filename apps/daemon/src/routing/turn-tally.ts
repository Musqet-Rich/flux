import type { EventPayloads, FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

// A session's turns as the router (create-router.ts) needs them, read off the logged events
// (ADR 0042 §§ 4, 5, 19, 22). A turn runs from its `turn.started` (or the session going `running`)
// to its `turn.ended`, so each turn inside a nudge sequence (§ 20), which keeps the session
// running, ends on its own; a process exit with a turn open ends it as a crash or an interrupt.
//
// Writes are tallied apart from the turn: those logged before the turn's `turn.started` are its
// own, and those logged after it (folded into it, or queued for the next) count for it and are
// carried on, counting for a later turn only if its provenance names their sender (route-parts.ts),
// until a turn that names it ends: a harness takes one queued write per turn, so a write may wait
// several. A write's sender is only known once its send returns, after the next turn may have
// started, so the test waits for the turn's end rather than its `turn.started`.

export interface TallyWrite {
  seq: number;
  text: string;
  // Sent by the operator (create-router.ts `operatorWrote`), not a sequence's own row.
  operator: boolean;
  // Logged after an earlier turn started and kept past its end.
  carried: boolean;
}

export interface TurnTally {
  // The last `turn.started`'s provenance and seq; empty and 0 when none was seen.
  provenance: string[];
  startSeq: number;
  writes: TallyWrite[];
  notifies: EventPayloads['notify'][];
  // The turn's last main-agent `msg.assistant` (§ 22 R2), and the text after its last notify.
  reply: { seq: number; text: string } | null;
  after: string;
  askAfterLastNotify: boolean;
  // The operator interrupted the turn (§ 4): its end is theirs, never a crash.
  interrupted: boolean;
  // A turn is open: started and not yet ended.
  open: boolean;
}

// How an event ends the open turn: at its `turn.ended`, a crash (`ended` with no `turn.ended`),
// or dropped (a close's idle, or an idle with no `turn.ended`, which routes nothing, § 4).
export type TurnEnd = 'idle' | 'crashed' | 'dropped' | null;

const fresh = (): TurnTally => ({
  provenance: [],
  startSeq: 0,
  writes: [],
  notifies: [],
  reply: null,
  after: '',
  askAfterLastNotify: false,
  interrupted: false,
  open: false,
});

const begin = (t: TurnTally, provenance: string[], seq: number): void => {
  Object.assign(t, { ...fresh(), writes: t.writes, provenance, startSeq: seq, open: true });
};

const state = (t: TurnTally, next: string): TurnEnd => {
  if (next === 'running' && !t.open) begin(t, [], 0);
  if (!t.open || next === 'running' || next === 'waiting_user') return null;
  if (next === 'ended') return t.interrupted ? 'idle' : 'crashed';
  return 'dropped';
};

const assistant = (t: TurnTally, seq: number, text: string): void => {
  t.reply = { seq, text };
  t.after = t.after === '' ? text : `${t.after}\n${text}`;
};

// Folds one event into the tally; returns how the turn ended when this event ends it.
const observe = (t: TurnTally, event: FluxEvent): TurnEnd => {
  if (!fluxEvent.isKnown(event) || event.parent !== undefined) return null;
  const { seq } = event;
  if (event.type === 'session.state') return state(t, event.payload.state);
  if (event.type === 'turn.ended') return t.open ? 'idle' : null;
  if (event.type === 'turn.started') begin(t, event.payload.provenance ?? [], seq);
  if (event.type === 'msg.user') {
    t.writes.push({ seq, text: event.payload.text, operator: false, carried: false });
  }
  if (event.type === 'ask') t.askAfterLastNotify = true;
  if (event.type === 'msg.assistant') assistant(t, seq, event.payload.text);
  if (event.type === 'notify') {
    t.notifies.push(event.payload);
    t.after = '';
    t.askAfterLastNotify = false;
  }
  return null;
};

// A `{self}` turn (a nudge, a compaction, a resume) takes none of the tallied writes, so a write
// sent during a `/compact` counts for the turn after it (slice gap G1).
const isSelf = (t: TurnTally): boolean => t.provenance.length === 1 && t.provenance[0] === 'self';

// The turn was routed or dropped. Its own writes (logged before it started) are gone, and so are
// carried ones it `named` (their sender is in its provenance); those logged after it started are
// carried on. A `{self}` turn leaves the writes as they were.
const reset = (t: TurnTally, named: (w: TallyWrite) => boolean): void => {
  const after = t.writes.filter((w) => !w.carried && t.startSeq > 0 && w.seq > t.startSeq);
  const waiting = t.writes.filter((w) => w.carried && !named(w));
  for (const w of after) w.carried = true;
  const kept = isSelf(t) ? t.writes : [...waiting, ...after];
  Object.assign(t, { ...fresh(), writes: kept });
};

// Nothing is open or waiting, so the tally may be forgotten.
const empty = (t: TurnTally): boolean => !t.open && t.writes.length === 0;

// A `turn.started` while a turn that is not `{self}` is still open: that turn never ended, so the
// router routes it as a crash before the new one begins.
const dangling = (t: TurnTally, event: FluxEvent): boolean =>
  event.type === 'turn.started' &&
  event.parent === undefined &&
  t.open &&
  t.startSeq > 0 &&
  !isSelf(t);

export const turnTally: {
  fresh: typeof fresh;
  observe: typeof observe;
  reset: typeof reset;
  empty: typeof empty;
  isSelf: typeof isSelf;
  dangling: typeof dangling;
} = { fresh, observe, reset, empty, isSelf, dangling };
