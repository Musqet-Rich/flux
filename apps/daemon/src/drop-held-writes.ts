import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { CommentStore } from './create-comment-store.ts';
import type { EventLog } from './create-event-log.ts';
import type { HeldStore, HeldWrite } from './create-held-store.ts';

// Held writes that will never be delivered (ADR 0042 § 20): an interrupt, a restart or clear, an
// archive or close, or a daemon start that is not a self-update. Each is logged as a
// `write.dropped` naming the held `msg.user` and its sender; the operator's comments it carried go
// back to pending, as the device's own pending set does when it offers the write back as a draft.
// The sequence's own record goes with them, so nothing is delivered later.

export interface DropDeps {
  log: EventLog;
  held: HeldStore;
  comments: Pick<CommentStore, 'unmark'>;
  // Absent at a daemon start, before any device is connected: the log alone carries the rows.
  emit?: (event: FluxEvent) => void;
}

const commentIdsOf = (log: EventLog, session: string, seq: number): string[] => {
  const event = log.read(session, seq - 1, 1).events.find((e) => e.seq === seq);
  if (event === undefined || !fluxEvent.isKnown(event) || event.type !== 'msg.user') return [];
  return event.payload.commentIds ?? [];
};

const sender = (write: HeldWrite) => {
  if (write.sender.kind === 'manager') return { by: 'manager', manager: write.sender.manager };
  return { by: write.sender.kind };
};

// `only` names the writes to drop (those sent to an agent that never took them); without it every
// held write goes, and the sequence's record with them.
export const dropHeldWrites = (
  deps: DropDeps,
  session: string,
  reason: string,
  only?: number[],
): HeldWrite[] => {
  const all = deps.held.held(session);
  const dropped = only === undefined ? all : all.filter((w) => only.includes(w.seq));
  for (const write of dropped) {
    const payload = { seq: write.seq, ...sender(write), reason };
    const event = deps.log.append(session, { type: 'write.dropped', payload });
    deps.emit?.(event);
    if (write.sender.kind === 'operator') {
      const ids = commentIdsOf(deps.log, session, write.seq);
      if (ids.length > 0) deps.comments.unmark(ids);
    }
  }
  if (only !== undefined) {
    for (const write of dropped) deps.held.unhold(session, write.seq);
    return dropped;
  }
  deps.held.release(session);
  deps.held.setSequence(session, null);
  return dropped;
};
