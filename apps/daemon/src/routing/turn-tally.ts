import type { EventPayloads, FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

// A session's running turn as the router (create-router.ts) needs it, read off the logged events
// (ADR 0042 §§ 4, 5, 19, 22). A turn runs from `running` to `idle` or `ended`; a nudge sequence
// (§ 20) keeps the session running across its steps, so each `turn.started` restarts the tally and
// the last turn, the delivered batch, is routed. Writes are kept across it, being logged first.

export interface TurnTally {
  // The last `turn.started`'s provenance; empty when none was seen.
  provenance: string[];
  // `msg.user` rows since the last routed turn end, oldest first.
  writes: { seq: number; text: string }[];
  notifies: EventPayloads['notify'][];
  // The turn's last main-agent `msg.assistant` (§ 22 R2), and the text after its last notify.
  reply: { seq: number; text: string } | null;
  after: string;
  askAfterLastNotify: boolean;
  // The operator interrupted the turn (§ 4): its end is theirs, never a crash.
  interrupted: boolean;
  // Whether the session is in a turn (`running` or `waiting_user`).
  running: boolean;
}

// How a state change ends a turn: `idle`, a crash, or a close's idle, which routes nothing (§ 4).
export type TurnEnd = 'idle' | 'crashed' | 'closed' | null;

const fresh = (): TurnTally => ({
  provenance: [],
  writes: [],
  notifies: [],
  reply: null,
  after: '',
  askAfterLastNotify: false,
  interrupted: false,
  running: false,
});

const turnStarted = (t: TurnTally, provenance: string[]): void => {
  t.provenance = provenance;
  t.notifies = [];
  t.reply = null;
  t.after = '';
  t.askAfterLastNotify = false;
};

const ended = (t: TurnTally, state: string, reason: string | undefined): TurnEnd => {
  const was = t.running;
  t.running = state === 'running' || state === 'waiting_user';
  if (!was || t.running) return null;
  if (state === 'idle') return reason === 'agent closed' ? 'closed' : 'idle';
  return state === 'ended' && !t.interrupted ? 'crashed' : 'idle';
};

// Folds one event into the tally; returns how the turn ended when this event ends it.
const observe = (t: TurnTally, event: FluxEvent): TurnEnd => {
  if (!fluxEvent.isKnown(event) || event.parent !== undefined) return null;
  if (event.type === 'session.state') return ended(t, event.payload.state, event.payload.reason);
  if (event.type === 'turn.started') turnStarted(t, event.payload.provenance ?? []);
  if (event.type === 'msg.user') t.writes.push({ seq: event.seq, text: event.payload.text });
  if (event.type === 'ask') t.askAfterLastNotify = true;
  if (event.type === 'notify') {
    t.notifies.push(event.payload);
    t.after = '';
    t.askAfterLastNotify = false;
  }
  if (event.type === 'msg.assistant') {
    const { text } = event.payload;
    t.reply = { seq: event.seq, text };
    t.after = t.after === '' ? text : `${t.after}\n${text}`;
  }
  return null;
};

// The turn was routed (or dropped): the next starts clean, its writes not yet logged.
const reset = (t: TurnTally): void => {
  Object.assign(t, { ...fresh(), running: t.running });
};

export const turnTally: {
  fresh: typeof fresh;
  observe: typeof observe;
  reset: typeof reset;
} = { fresh, observe, reset };
