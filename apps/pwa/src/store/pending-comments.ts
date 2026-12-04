import type { CodeRef } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { LogFold } from './log-fold.ts';

// Comments the operator has left but not yet sent (architecture.md § PWA `pendingComments`):
// every `comment.added` that no later `comment.sent` names and no `comment.removed` withdrew.
// A `session.cleared` marker is not a boundary here: the comments are about the code, not the
// conversation, and go with the next message to the fresh agent. A `write.dropped` naming a held
// message reverses that message's `comment.sent` (ADR 0042 § 20): the box put those comments back
// to pending, so they go with the next message, the dropped one's draft resent or not.

export interface PendingComment {
  commentId: string;
  ref: CodeRef;
  text: string;
}

interface Pending {
  added: Map<string, PendingComment>;
  // What each message took, by its seq, so a drop can put them back.
  sent: Map<number, PendingComment[]>;
}

const take = (acc: Pending, ids: readonly string[], msgSeq: number): boolean => {
  const taken = ids.flatMap((id) => {
    const comment = acc.added.get(id);
    acc.added.delete(id);
    return comment === undefined ? [] : [comment];
  });
  if (taken.length > 0) acc.sent.set(msgSeq, taken);
  return taken.length > 0;
};

const restore = (acc: Pending, msgSeq: number): boolean => {
  const taken = acc.sent.get(msgSeq);
  if (taken === undefined) return false;
  acc.sent.delete(msgSeq);
  for (const comment of taken) acc.added.set(comment.commentId, comment);
  return true;
};

// In the order they were added, by id (one put back by a drop goes last). A comment event
// returns a fresh wrapper so readers see the change; any other event leaves the value alone.
export const pendingComments: LogFold<Pending> = {
  init: () => ({ added: new Map(), sent: new Map() }),
  step: (acc, event) => {
    if (!fluxEvent.isKnown(event)) return acc;
    const { added, sent } = acc;
    if (event.type === 'comment.added') added.set(event.payload.commentId, event.payload);
    else if (event.type === 'comment.removed') {
      if (!added.delete(event.payload.commentId)) return acc;
    } else if (event.type === 'comment.sent') {
      if (!take(acc, event.payload.commentIds, event.payload.msgSeq)) return acc;
    } else if (event.type === 'write.dropped') {
      // Only the operator's comments ride a write, and only theirs go back to pending on the box.
      if (event.payload.by !== 'operator' || !restore(acc, event.payload.seq)) return acc;
    } else return acc;
    return { added, sent };
  },
};
