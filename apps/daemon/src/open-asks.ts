import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { EventLog } from './create-event-log.ts';

// A session's asks still open in its log: an `ask` with no `ask.answered` for its id. The log is
// the record: every settled ask, answered, timed out or aborted, logs its answer.

const readAll = (log: EventLog, session: string): FluxEvent[] => {
  const events: FluxEvent[] = [];
  let since = 0;
  for (;;) {
    const page = log.read(session, since);
    events.push(...page.events);
    const last = page.events.at(-1);
    if (page.complete || last === undefined) return events;
    since = last.seq;
  }
};

const openIn = (events: FluxEvent[]): string[] => {
  const open = new Set<string>();
  for (const event of events) {
    if (!fluxEvent.isKnown(event)) continue;
    if (event.type === 'ask') open.add(event.payload.askId);
    else if (event.type === 'ask.answered') open.delete(event.payload.askId);
  }
  return [...open];
};

export const openAsks = (log: EventLog, session: string): string[] => openIn(readAll(log, session));
