import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import { adoptedNote } from '../tree/adopted-note.ts';
import { updateTexts } from '../update/update-texts.ts';

// Sources that make no turn a manager's: the child carries on with it by itself.
const unrouted = new Set(['operator', 'self', 'update']);

// Whose turn a restart cut off: the operator's alone (the box's own notes in it aside), the box's
// (one that resumed after an update too), or else its manager's. A turn of the box's own that
// followed the operator's (an update's warning, or its message to resume) still carries on the
// operator's work, so it is theirs.
export type TurnOwner = 'manager' | 'operator' | 'box';

// A row's sender. The box's own rows from an older build name none and show only by their text: an
// update's (ADR 0048) or an adoption note (#226).
const box = (text: string): boolean => updateTexts.isOwn(text) || adoptedNote.isOwn(text);
const senderOf = (row: { from?: string; text: string }): string =>
  row.from ?? (box(row.text) ? 'self' : 'unnamed');

const selfOnly = (sources: readonly string[]): boolean =>
  sources.length > 0 && sources.every((source) => source === 'self');

// The sources of the session's latest turn that was not the box's own.
const lastWork = (log: EventLog, session: string): string[] =>
  log
    .typedSince(session, 0, ['turn.started'])
    .flatMap((e) =>
      fluxEvent.isKnown(e) && e.type === 'turn.started' ? [e.payload.provenance ?? []] : [],
    )
    .findLast((sources) => !selfOnly(sources)) ?? [];

// Who the turn a restart cut off was for (ADR 0042 § 12; the rule is spelled out in
// restart-entries.ts). A row still held (`deferred`) counts for nothing: it is delivered after an
// update, or dropped and named after any other start (ADR 0042 § 20).
export const turnOwner = (
  log: EventLog,
  session: string,
  inFlight: ReadonlySet<string>,
): TurnOwner => {
  if (inFlight.has(session)) return 'manager';
  const start = log.lastOfType(session, 'turn.started');
  if (start === null || !fluxEvent.isKnown(start) || start.type !== 'turn.started') {
    return 'manager';
  }
  const from = start.payload.provenance ?? [];
  const sent = log.typedSince(session, start.seq, ['msg.user']).flatMap((e) => {
    if (!fluxEvent.isKnown(e) || e.type !== 'msg.user') return ['unnamed'];
    return e.payload.deferred === true ? [] : [senderOf(e.payload)];
  });
  const sources = [...from, ...sent];
  if (from.length === 0 || sources.some((source) => !unrouted.has(source))) return 'manager';
  const work = selfOnly(sources) ? lastWork(log, session) : sources;
  return work.includes('operator') && work.every((s) => s === 'operator' || s === 'self')
    ? 'operator'
    : 'box';
};
