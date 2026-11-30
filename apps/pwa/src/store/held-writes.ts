import type { Attachment, EventPayloads, FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { LogFold } from './log-fold.ts';

// Writes the box held while the session saved its notes and compacted (ADR 0042 § 20,
// protocol.md § 5): each `msg.user` with `deferred`, until it is delivered or dropped, and the
// drafts offered back for the operator's dropped ones.
//
// The box logs nothing when it delivers a held write, so delivery is read from what follows:
// the compact step is over at the first `turn.ended` after the box's own `/compact` (a
// top-level `msg.user` without `deferred`, logged after the held write), and the box then sends
// what it held; and a `session.state` other than `running` ends the hold whatever happened,
// since the box reports the session running from the hold until the delivered turn ends. A
// `write.dropped` naming the write wins over both, whenever it lands.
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
  // Held writes not yet delivered, by seq, with whether the box's `/compact` has gone since.
  waiting: Map<number, boolean>;
  dropped: Set<number>;
  // Every held write's payload, for the offer should it be dropped.
  sent: Map<number, EventPayloads['msg.user']>;
  offers: Map<number, DraftOffer>;
}

const isCompact = (text: string): boolean => {
  const trimmed = text.trim();
  return trimmed === '/compact' || trimmed.startsWith('/compact ');
};

const onUser = (acc: HeldWrites, seq: number, payload: EventPayloads['msg.user']): boolean => {
  let changed = false;
  if (payload.draftOf !== undefined) changed = acc.offers.delete(payload.draftOf);
  if (payload.deferred === true) {
    acc.waiting.set(seq, false);
    acc.sent.set(seq, payload);
    return true;
  }
  if (!isCompact(payload.text)) return changed;
  for (const held of acc.waiting.keys()) acc.waiting.set(held, true);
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

// Delivers the writes that `pick` says the box has sent; false when none.
const deliver = (acc: HeldWrites, pick: (compactSent: boolean) => boolean): boolean => {
  const done = [...acc.waiting].filter(([, compactSent]) => pick(compactSent));
  for (const [seq] of done) acc.waiting.delete(seq);
  return done.length > 0;
};

const step = (acc: HeldWrites, event: FluxEvent): boolean => {
  if (event.parent !== undefined || !fluxEvent.isKnown(event)) return false;
  if (event.type === 'msg.user') return onUser(acc, event.seq, event.payload);
  if (event.type === 'write.dropped') {
    onDropped(acc, event.payload);
    return true;
  }
  if (event.type === 'turn.ended') return deliver(acc, (compactSent) => compactSent);
  if (event.type === 'session.state' && event.payload.state !== 'running') {
    return deliver(acc, () => true);
  }
  return false;
};

// A step that changes anything returns a fresh wrapper over the same collections (log-fold.ts).
const fold: LogFold<HeldWrites> = {
  init: () => ({ waiting: new Map(), dropped: new Set(), sent: new Map(), offers: new Map() }),
  step: (acc, event) => (step(acc, event) ? { ...acc } : acc),
};

// How a `msg.user` row shows: held until delivered, dropped once the box said so, else as sent.
const stateOf = (acc: HeldWrites, seq: number): HeldState | null => {
  if (acc.dropped.has(seq)) return 'dropped';
  return acc.waiting.has(seq) ? 'held' : null;
};

export const heldWrites: { fold: typeof fold; stateOf: typeof stateOf } = { fold, stateOf };
