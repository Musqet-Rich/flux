import type { EventPayloads, FluxEvent, ReportFields } from '@flux/protocol';
import { fluxEvent, reportPayload } from '@flux/protocol';

import { nudgeTexts } from '../nudge-texts.ts';

// A session's turns as the router (create-router.ts) needs them, read off the logged events
// (ADR 0042 §§ 4, 5, 19, 22). A turn runs from its `turn.started` (or the session going `running`)
// to its `turn.ended`, so each turn inside a nudge sequence (§ 20), which keeps the session
// running, ends on its own; a process exit with a turn open ends it as a crash or an interrupt.
//
// Which writes a turn took follows turn-provenance.ts. On a harness that folds a write sent mid-turn
// into the running turn (Claude, pi), a turn takes every write waiting when it ends: those it
// started with and those folded in. On one that runs a queued write as its own turn (opencode), a
// turn takes exactly the writes its `turn.started` lists. A `{self}` turn (a nudge, a compaction, a
// resume) takes none, so a write sent during a `/compact` counts for the turn after it (slice gap
// G1). A held write (`deferred`, § 20) is taken only by the turn that lists it, its delivered
// batch, and dropped with its `write.dropped`. A turn's writes are dropped when it ends, and every
// write when the process goes (route-parts.ts; a held write stays, the sequence delivering it to
// the next process) or the operator interrupts, as turn-provenance.ts drops them.

export interface TallyWrite {
  seq: number;
  text: string;
  // Sent by the operator (create-router.ts `operatorWrote`), not a sequence's own row.
  operator: boolean;
  // Held by a nudge sequence, to be delivered later in a batch.
  deferred: boolean;
}

export interface TurnTally {
  // The last `turn.started`'s provenance, seq and listed writes; empty, 0 and empty when none.
  provenance: string[];
  startSeq: number;
  listed: number[];
  writes: TallyWrite[];
  notifies: EventPayloads['notify'][];
  // The turn's `flux_report` calls (ADR 0063 § 4), oldest first: what its typed wake rule reads
  // (wake-rule.ts). The box checked each when it was logged; one that fails now is left out.
  reports: ReportFields[];
  // The agent rang the phone itself in this turn with flux_push (ADR 0063 § 3): a `push` the box
  // did not log `notPushed`, rung or held for quiet hours. Its turn's end never rings again.
  pushed: boolean;
  // The turn's last main-agent `msg.assistant` (§ 22 R2), and the text after its last notify.
  reply: { seq: number; text: string } | null;
  after: string;
  // The operator interrupted the turn (§ 4): its end is theirs, never a crash.
  interrupted: boolean;
  // A nudge sequence's step limit killed the turn (§ 20): its end is never a crash.
  limited: boolean;
  // Seqs a `write.dropped` named during the turn: never held commands still to run.
  dropped: number[];
  // A turn is open: started and not yet ended.
  open: boolean;
  // The turn, not `{self}`, logged a `/compact` the box sent as its own (`from: self`): the agent's
  // `flux_compact`, pausing it to compact (ADR 0055). A manager's or the operator's is not.
  paused: boolean;
}

// How an event ends the open turn: at its `turn.ended`, a crash (`ended` with no `turn.ended`),
// or dropped (an idle with no `turn.ended`, a close's, which routes nothing, § 4).
export type TurnEnd = 'idle' | 'crashed' | 'dropped' | null;

// The agent's own `/compact`, by its sender: a manager's may land inside a turn the harness started
// and the operator's or a held one inside a running turn, and neither pauses it.
const isOwnCompact = (payload: EventPayloads['msg.user']): boolean =>
  payload.from === 'self' && /^\/compact(?:\s|$)/u.test(payload.text);

const fresh = (): TurnTally => ({
  provenance: [],
  startSeq: 0,
  listed: [],
  writes: [],
  notifies: [],
  reports: [],
  pushed: false,
  reply: null,
  after: '',
  interrupted: false,
  limited: false,
  dropped: [],
  open: false,
  paused: false,
});

const begin = (t: TurnTally, provenance: string[], seq: number, listed: number[]): void => {
  Object.assign(t, { ...fresh(), writes: t.writes, provenance, startSeq: seq, listed, open: true });
};

const state = (t: TurnTally, next: string): TurnEnd => {
  if (next === 'running' && !t.open) begin(t, [], 0, []);
  if (!t.open || next === 'running' || next === 'waiting_user') return null;
  if (next === 'ended') return t.interrupted || t.limited ? 'idle' : 'crashed';
  return 'dropped';
};

const assistant = (t: TurnTally, seq: number, text: string): void => {
  t.reply = { seq, text };
  t.after = t.after === '' ? text : `${t.after}\n${text}`;
};

const started = (t: TurnTally, event: FluxEvent & { payload: EventPayloads['turn.started'] }) => {
  begin(t, event.payload.provenance ?? [], event.seq, event.payload.writes ?? []);
};

// Folds one event into the tally; returns how the turn ended when this event ends it.
const observe = (t: TurnTally, event: FluxEvent): TurnEnd => {
  if (!fluxEvent.isKnown(event) || event.parent !== undefined) return null;
  const { seq } = event;
  if (event.type === 'session.state') return state(t, event.payload.state);
  if (event.type === 'turn.ended') return t.open ? 'idle' : null;
  if (event.type === 'turn.started') started(t, event);
  if (event.type === 'msg.user') {
    const deferred = event.payload.deferred === true;
    t.writes.push({ seq, text: event.payload.text, operator: false, deferred });
    if (t.open && !isSelf(t) && isOwnCompact(event.payload)) t.paused = true;
  }
  if (event.type === 'write.dropped') {
    t.writes = t.writes.filter((w) => w.seq !== event.payload.seq);
    t.dropped.push(event.payload.seq);
  }
  if (event.type === 'msg.assistant') assistant(t, seq, event.payload.text);
  if (event.type === 'push' && event.payload.notPushed !== true) t.pushed = true;
  if (event.type === 'report' && reportPayload.typed(event.payload)) t.reports.push(event.payload);
  if (event.type === 'notify') {
    t.notifies.push(event.payload);
    t.after = '';
  }
  return null;
};

const isSelf = (t: TurnTally): boolean => t.provenance.length === 1 && t.provenance[0] === 'self';

// The writes the turn took; `folds` for a harness that folds a mid-turn write in.
const taken = (t: TurnTally, folds: boolean): TallyWrite[] => {
  if (isSelf(t)) return [];
  return t.writes.filter((w) => t.listed.includes(w.seq) || (folds && !w.deferred));
};

// The turn was routed or dropped: the writes it took go with it.
const reset = (t: TurnTally, folds: boolean): void => {
  const gone = new Set(taken(t, folds));
  Object.assign(t, { ...fresh(), writes: t.writes.filter((w) => !gone.has(w)) });
};

// A `turn.started` while a turn that is not `{self}` is still open: that turn never ended, so the
// router routes it before the new one begins.
const dangling = (t: TurnTally, event: FluxEvent): boolean =>
  event.type === 'turn.started' &&
  event.parent === undefined &&
  t.open &&
  t.startSeq > 0 &&
  !isSelf(t);

// A `msg.user` row the tally never saw (logged before a daemon restart or before the chain gate
// opened), read back from the log; null when the seq is not one.
export type RowOf = (seq: number) => Pick<TallyWrite, 'text' | 'deferred'> | null;

// How a dangling turn ends: the operator's interrupt, or a step limit's, ends it as it stands;
// dropped when what started it was only held slash commands (`/model`), which may emit no `result`
// and so no `turn.ended` before the nudge sequence sends what is next (sequence-steps.ts
// `afterCommand`), whatever they printed; else a crash, since it never ended (a process that
// crashed mid-batch while the sequence carries on shows no `ended`).
const danglingEnd = (t: TurnTally, rowOf: RowOf): TurnEnd => {
  if (t.interrupted || t.limited) return 'idle';
  const isHeldCommand = (seq: number): boolean => {
    if (t.dropped.includes(seq)) return false;
    const row = t.writes.find((w) => w.seq === seq) ?? rowOf(seq);
    return row !== null && row.deferred && nudgeTexts.isCommand(row.text);
  };
  return t.listed.length > 0 && t.listed.every((seq) => isHeldCommand(seq)) ? 'dropped' : 'crashed';
};

// Nothing is open or waiting, so the tally may be forgotten.
const empty = (t: TurnTally): boolean => !t.open && t.writes.length === 0;

export const turnTally: {
  fresh: typeof fresh;
  observe: typeof observe;
  taken: typeof taken;
  reset: typeof reset;
  empty: typeof empty;
  dangling: typeof dangling;
  danglingEnd: typeof danglingEnd;
} = { fresh, observe, taken, reset, empty, dangling, danglingEnd };
