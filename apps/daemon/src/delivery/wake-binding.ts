import type { KnownEvent } from '@flux/protocol';

import type { WakeOutcome } from '../routing/create-inbox-store.ts';

// A delivery in flight on one manager (ADR 0042 § 7), pure: its entries are bound to the turn the
// wake itself starts, the first `turn.started` whose provenance names `wake` (a `self` compaction
// run ahead of it, § 20, is not that turn), and settled by how that turn ends:
// - its `turn.ended`: delivered, unless it ended on an error (`error`, or pi's `stopReason`
//   `error`), which sends them back to `queued` with a failure;
// - the process ending (a crash, or before the turn started), or an idle with no `turn.ended`
//   (a close mid-turn): back to `queued` with a failure;
// - a crash nobody caused once the wake turn started, which a nudge sequence carries on past
//   (`crashed`, slice gap G32): that turn's later `turn.ended` is a failure too;
// - the wake write dropped by a nudge sequence (§ 20): the same;
// - after an operator interrupt of the wake turn, either end is `interrupted`: digest counts as
//   delivered, asks and waking entries go back to ride along with the operator's next message;
// - an operator interrupt before the wake turn started (its write held by a nudge sequence, say)
//   makes a failing end before that turn starts `refused`: back to `queued` with no failure, since
//   the operator caused it. A wake turn that starts after it and then fails is `failed` as usual.

export interface Binding {
  wakeSeq: number;
  // The wake's `msg.user` seq, once the supervisor has logged it.
  msgSeq: number | null;
  started: boolean;
  interrupted: boolean;
  // The operator interrupted before the wake's turn started, and it has not started since.
  cutShort: boolean;
  // It rides along with the operator's write (§ 7): a crash in it never marks the manager `down`,
  // since § 10 names a wake turn.
  ride: boolean;
  // Its process crashed after the wake turn started, and a nudge sequence carried on.
  crashed: boolean;
}

const bind = (wakeSeq: number, ride = false): Binding => ({
  wakeSeq,
  ride,
  msgSeq: null,
  started: false,
  interrupted: false,
  cutShort: false,
  crashed: false,
});

const ended = (b: Binding, failed: boolean): WakeOutcome => {
  if (b.interrupted) return 'interrupted';
  if (!failed) return 'delivered';
  return b.cutShort ? 'refused' : 'failed';
};

// How the manager's event settles the binding, or null when it does not.
const observe = (b: Binding, event: KnownEvent): WakeOutcome | null => {
  if (event.type === 'turn.started') {
    if (event.payload.provenance?.includes('wake') !== true) return null;
    b.started = true;
    b.cutShort = false;
    return null;
  }
  if (event.type === 'turn.ended') {
    if (!b.started) return null;
    const { error, stopReason } = event.payload;
    return ended(b, error === true || stopReason === 'error' || b.crashed);
  }
  // An idle with no `turn.ended` before it (a close mid-turn) is a turn that never finished.
  if (event.type === 'session.state') {
    const { state } = event.payload;
    return state === 'ended' || (state === 'idle' && b.started) ? ended(b, true) : null;
  }
  if (event.type === 'write.dropped' && event.payload.seq === b.msgSeq) return ended(b, true);
  return null;
};

export const wakeBinding: { bind: typeof bind; observe: typeof observe } = { bind, observe };
