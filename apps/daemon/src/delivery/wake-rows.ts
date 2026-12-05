import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import { wakeText } from './wake-text.ts';

// What a delivery (create-delivery.ts) reads from and writes to the stores: a session's record,
// the manager's `wake` row, and the wake text with each entry's child title and final reply.

const recordOf = (sessions: SessionStore, session: string): SessionRecord | null => {
  try {
    return sessions.get(session);
  } catch {
    return null;
  }
};

// `ride`: the entries ride along with the operator's message (§ 7), which the row says, so no
// paced-wake count (§§ 6, 10, 11) takes it.
const wakeEvent = (
  log: EventLog,
  manager: string,
  moved: readonly InboxEntry[],
  ride: boolean,
): FluxEvent => {
  const entries = moved.map((e) => e.id);
  const superseded = moved.flatMap((e) => e.supersedes);
  const payload = { entries, superseded, ...(ride ? { operator: true } : {}) };
  return log.append(manager, { type: 'wake', payload });
};

// The reply an entry carries (§ 22 R2): the `msg.assistant` at its `replySeq` on the child's log.
const replyOf = (log: EventLog, e: InboxEntry): string | null => {
  if (e.replySeq === null) return null;
  const [event] = log.read(e.child, e.replySeq - 1, 1).events;
  if (event?.seq !== e.replySeq || !fluxEvent.isKnown(event)) return null;
  return event.type === 'msg.assistant' ? event.payload.text : null;
};

const textOf = (
  stores: { log: EventLog; sessions: SessionStore },
  manager: string,
  moved: readonly InboxEntry[],
): string => {
  const entries = moved.map((entry) => ({
    entry,
    title: recordOf(stores.sessions, entry.child)?.title ?? entry.child,
    reply: replyOf(stores.log, entry),
  }));
  return wakeText.render(entries, stores.sessions.context(manager).tokens);
};

export const wakeRows: {
  recordOf: typeof recordOf;
  wakeEvent: typeof wakeEvent;
  textOf: typeof textOf;
} = { recordOf, wakeEvent, textOf };
