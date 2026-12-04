import type { Attachment, EventPayloads, FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { LogFold } from './log-fold.ts';

// Writes the box held while the session saved its notes and compacted (ADR 0042 § 20,
// protocol.md § 5): each `msg.user` with `deferred`, until it is delivered or dropped, and the
// drafts offered back for the operator's dropped ones.
//
// The box logs nothing when it delivers a held write, so delivery is read from what follows,
// mirroring its sequence (apps/daemon/src/sequence-steps.ts `deliverNext`). Once its own
// `/compact` has gone (a top-level `msg.user` without `deferred`, and, from a box that logs
// `turn.started`, the `["self"]` turn after it, since a manager's `/compact` may first wait out a
// turn the harness started, whose end sends nothing), each `turn.ended` sends what is
// held at that moment: the first held slash command alone, while one is held, else every held
// write as one turn, those held during the compact turn or behind a command included. A
// `session.state` other than `running` ends every hold, since the box reports the session running
// until the delivered turn ends, and ends the sequence; its nudge (a `msg.user` beginning
// `Flux:`) starts the next one. A `write.dropped` naming the write wins, whenever it lands.
//
// A dropped write the operator sent is offered back as a draft, whole (its text and files; its
// comments come back through pending-comments.ts), until a later message carries `draftOf` with
// its seq: then some device resent it and every device clears the offer. Dismissing one is this
// device's own business (dismissed-drafts.ts).

export interface DraftOffer {
  seq: number;
  text: string;
  attachments: Attachment[];
  reason: string;
}

export type HeldState = 'held' | 'dropped';

export interface HeldWrites {
  // Held writes not yet delivered, in arrival order, by seq, with whether each is a slash command.
  waiting: Map<number, boolean>;
  // The box's `/compact` has gone in the sequence under way, so a turn's end sends what is held.
  compacted: boolean;
  // A `/compact` row whose turn has not started yet, on a box that logs `turn.started`; and whether
  // this log has any.
  compactLogged: boolean;
  provenance: boolean;
  dropped: Set<number>;
  // Every held write's payload, for the offer should it be dropped.
  sent: Map<number, EventPayloads['msg.user']>;
  offers: Map<number, DraftOffer>;
}

const isCompact = (text: string): boolean => {
  const trimmed = text.trim();
  return trimmed === '/compact' || trimmed.startsWith('/compact ');
};

// The box's own test for a command (apps/daemon/src/nudge-texts.ts `isCommand`).
const isCommand = (text: string): boolean => /^\/\S+/u.test(text.trim());

const onUser = (acc: HeldWrites, seq: number, payload: EventPayloads['msg.user']): boolean => {
  let changed = false;
  if (payload.draftOf !== undefined) changed = acc.offers.delete(payload.draftOf);
  if (payload.deferred === true) {
    acc.waiting.set(seq, isCommand(payload.text));
    acc.sent.set(seq, payload);
    return true;
  }
  if (isCompact(payload.text)) {
    acc.compacted = !acc.provenance;
    acc.compactLogged = acc.provenance;
  } else if (payload.text.startsWith('Flux:')) {
    acc.compacted = false;
    acc.compactLogged = false;
  }
  return changed;
};

const onDropped = (acc: HeldWrites, payload: EventPayloads['write.dropped']): void => {
  const { seq, by, reason } = payload;
  acc.waiting.delete(seq);
  acc.dropped.add(seq);
  const held = acc.sent.get(seq);
  if (by !== 'operator' || held === undefined) return;
  acc.offers.set(seq, { seq, text: held.text, attachments: held.attachments ?? [], reason });
};

// What the box sends at a turn's end once it has compacted: the first held command alone, else
// every held write; false when nothing was held.
const sendNext = (acc: HeldWrites): boolean => {
  if (!acc.compacted || acc.waiting.size === 0) return false;
  const command = [...acc.waiting].find(([, isCmd]) => isCmd);
  if (command === undefined) acc.waiting.clear();
  else acc.waiting.delete(command[0]);
  return true;
};

const step = (acc: HeldWrites, event: FluxEvent): boolean => {
  if (event.parent !== undefined || !fluxEvent.isKnown(event)) return false;
  if (event.type === 'msg.user') return onUser(acc, event.seq, event.payload);
  if (event.type === 'write.dropped') {
    onDropped(acc, event.payload);
    return true;
  }
  if (event.type === 'turn.ended') return sendNext(acc);
  if (event.type === 'turn.started') {
    acc.provenance = true;
    const self = event.payload.provenance?.join() === 'self';
    if (self && acc.compactLogged) acc.compacted = true;
    acc.compactLogged &&= !self;
    return false;
  }
  if (event.type === 'session.state' && event.payload.state !== 'running') {
    acc.compacted = false;
    acc.compactLogged = false;
    const any = acc.waiting.size > 0;
    acc.waiting.clear();
    return any;
  }
  return false;
};

// A step that changes anything returns a fresh wrapper over the same collections (log-fold.ts).
const fold: LogFold<HeldWrites> = {
  init: () => ({
    waiting: new Map(),
    compacted: false,
    compactLogged: false,
    provenance: false,
    dropped: new Set(),
    sent: new Map(),
    offers: new Map(),
  }),
  step: (acc, event) => (step(acc, event) ? { ...acc } : acc),
};

// How a `msg.user` row shows: held until delivered, dropped once the box said so, else as sent.
const stateOf = (acc: HeldWrites, seq: number): HeldState | null => {
  if (acc.dropped.has(seq)) return 'dropped';
  return acc.waiting.has(seq) ? 'held' : null;
};

export const heldWrites: { fold: typeof fold; stateOf: typeof stateOf } = { fold, stateOf };
