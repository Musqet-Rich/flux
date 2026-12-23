import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { Span } from './stuck-clock.ts';

// The stretches a manager spent in a turn, oldest first, for § 10's clock (stuck-clock.ts), read
// from its logged states, so they are right after a daemon start too. The one still running ends
// at `now`. Only the newest states are read: what is older counts as idle, so a clock runs early
// rather than never.

const states = 200;

export const managerTurns = (
  log: Pick<EventLog, 'newest'>,
  manager: string,
  now: number,
): Span[] => {
  const newest = log.newest({ types: ['session.state'], session: manager, limit: states });
  const spans: Span[] = [];
  let from: number | null = null;
  for (const e of newest.toReversed()) {
    if (!fluxEvent.isKnown(e) || e.type !== 'session.state') continue;
    const { state } = e.payload;
    const inTurn = state === 'running' || state === 'waiting_user';
    if (inTurn) from ??= Date.parse(e.ts);
    else if (from !== null) {
      spans.push({ from, to: Date.parse(e.ts) });
      from = null;
    }
  }
  if (from !== null) spans.push({ from, to: now });
  return spans;
};
