import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

// The quick replies a session offers now (`flux_choices`, ADR 0063 § 3): those of the latest
// `choices` row in its latest turn, the row's own array, so a tap on it can be told from a later
// offer. A later call in the same turn replaces them; the operator answering (a top-level
// `msg.user` they sent, from any device), the next turn starting or the context being cleared
// ends them. A message the box
// or a manager sent is no answer, nor is a subagent's prompt. Null when there are none. `events`
// is the session's timeline in log order; an unknown row is skipped.

export const currentChoices = (events: readonly FluxEvent[]): readonly string[] | null => {
  // Back from the tail without copying the log: this runs on every row that lands.
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event === undefined || !fluxEvent.isKnown(event) || event.parent !== undefined) continue;
    // An empty offer is none (the wire guard is loose; the box refuses one today).
    if (event.type === 'choices')
      return event.payload.options.length > 0 ? event.payload.options : null;
    if (event.type === 'turn.started' || event.type === 'session.cleared') return null;
    // A row with no `from` predates the field and is the operator's (useCommandHistory too).
    if (event.type === 'msg.user' && (event.payload.from ?? 'operator') === 'operator') return null;
  }
  return null;
};
