import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import { adoptedNote } from '../tree/adopted-note.ts';
import { updateTexts } from '../update/update-texts.ts';

const unrouted = new Set(['operator', 'self']);

// A row that makes no turn a manager's: the operator's, or the box's own, which an older build's
// row, naming no sender, shows only by its text: an update's (ADR 0048) or an adoption note (#226).
const box = (text: string): boolean => updateTexts.isOwn(text) || adoptedNote.isOwn(text);
const apart = ({ from, text }: { from?: string; text: string }): boolean =>
  from === undefined ? box(text) : unrouted.has(from);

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
  const other = (e: (typeof sent)[number]): boolean =>
    !(fluxEvent.isKnown(e) && e.type === 'msg.user' && apart(e.payload));
  if (sent.some((e) => other(e))) return true;
  const p = start.payload.provenance ?? [];
  return p.length === 0 || p.some((source) => !unrouted.has(source));
};
