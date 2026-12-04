import type { KnownEvent } from '@flux/protocol';

import { parseReport } from '../routing/parse-report.ts';

// How one logged event moves a session's latched "needs you" and "crashed" (ADR 0042 § 17), pure.
// Set by what reached the operator: a `blocked` or a crash of a session that is not routed, a
// field-marshal `done` whose `needs:` is not exactly `none` (unparseable counts: when unsure,
// wake), and anything escalated to the phone (§ 10). Cleared by the session's next `operator`
// turn, its next `done` or `blocked`, for a routed one its manager's next send, and for a crash
// its next `running`. An open ask is not latched: the chip reads it off `waiting_user`.

export interface Latches {
  needsYou: boolean;
  crashed: boolean;
}

export interface FoldContext {
  // It reports to a `chain` manager; `marshal` is a `chain` manager with no parent.
  routed: boolean;
  marshal: boolean;
  parent: string | undefined;
  // It was in a turn when this event came, and the operator had interrupted that turn.
  inTurn: boolean;
  interrupted: boolean;
}

const notified = (l: Latches, level: string, summary: string, c: FoldContext): Latches => {
  if (level === 'blocked') return { ...l, needsYou: !c.routed };
  if (level !== 'done') return l;
  return { ...l, needsYou: c.marshal && parseReport(summary)?.needsNone !== true };
};

const clearedBy = (provenance: readonly string[], c: FoldContext): boolean =>
  provenance.includes('operator') ||
  (c.parent !== undefined && provenance.includes(`manager:${c.parent}`));

const stateChanged = (l: Latches, state: string, c: FoldContext): Latches => {
  if (state === 'running' || state === 'waiting_user') {
    return l.crashed ? { needsYou: false, crashed: false } : l;
  }
  if (state !== 'ended' || !c.inTurn || c.interrupted) return l;
  return { needsYou: l.needsYou || !c.routed, crashed: true };
};

export const attentionFold = (l: Latches, event: KnownEvent, c: FoldContext): Latches => {
  if (event.type === 'notify') return notified(l, event.payload.level, event.payload.summary, c);
  if (event.type === 'turn.started') {
    return clearedBy(event.payload.provenance ?? [], c) ? { ...l, needsYou: false } : l;
  }
  if (event.type === 'session.state') return stateChanged(l, event.payload.state, c);
  return event.type === 'escalated' ? { ...l, needsYou: true } : l;
};
