import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

// The quick replies a session offers now (`flux_choices`, ADR 0063 § 3): those of the latest
// `choices` row in its latest turn. A later call in the same turn replaces them; the operator
// answering (any `msg.user` after them) or the next turn starting ends them. Null when there are
// none. `events` is the session's timeline in log order; an unknown row is skipped.
export const currentChoices = (events: readonly FluxEvent[]): string[] | null => {
  for (const event of events.toReversed()) {
    if (!fluxEvent.isKnown(event)) continue;
    if (event.type === 'choices') return event.payload.options;
    if (event.type === 'msg.user' || event.type === 'turn.started') return null;
  }
  return null;
};
