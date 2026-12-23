import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import { adoptedNote } from '../tree/adopted-note.ts';
import { updateTexts } from '../update/update-texts.ts';

const unrouted = new Set(['operator', 'self']);

// A row the box wrote (`self`): an update's (ADR 0048) or an adoption note (#226).
const box = (text: string): boolean => updateTexts.isOwn(text) || adoptedNote.isOwn(text);

// Whether the turn a restart cut off was a manager's (ADR 0042 § 12; the rule is spelled out in
// restart-entries.ts).
export const routedTurn = (
  log: EventLog,
  session: string,
  inFlight: ReadonlySet<string>,
): boolean => {
  if (inFlight.has(session)) return true;
  const start = log.lastOfType(session, 'turn.started');
  if (start === null || !fluxEvent.isKnown(start) || start.type !== 'turn.started') return true;
  const sent = log.typedSince(session, start.seq, ['msg.user']);
  const own = (e: (typeof sent)[number]): boolean =>
    fluxEvent.isKnown(e) && e.type === 'msg.user' && box(e.payload.text);
  if (sent.some((e) => !own(e))) return true;
  const p = start.payload.provenance ?? [];
  return p.length === 0 || p.some((source) => !unrouted.has(source));
};
