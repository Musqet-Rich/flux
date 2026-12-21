import type { KnownEvent } from '@flux/protocol';

import { parseReport } from '../routing/parse-report.ts';

// How one logged event moves a session's latched "needs you" and "crashed" (ADR 0042 § 17), pure.
// Set by what reached the operator: a `blocked` or a crash of a session that is not routed, a
// field-marshal `done` whose `needs:` is not exactly `none` (unparseable counts: when unsure,
// wake), and anything escalated to the phone (§ 10). Cleared by the session's next `operator`
// turn or an operator message joining a running one (create-attention.ts, ADR 0057), its next
// `done` or `blocked`, a field marshal's `info` with `needs: none` (ADR 0057), for a routed one its manager's next send, and for a crash
// its next `running`, which clears only the "needs you" that crash set. An open ask is not
// latched: the chip reads it off `waiting_user`, and an escalated one stops needing the operator
// once answered, so leaving `waiting_user` clears what that escalation set. Anything else that
// sets or clears the latch drops both markers, so a later exit never clears another cause.
// A `flux_report` (ADR 0063 § 4) moves it by its typed fields alone: a `blocked` or a `question`
// is a `blocked` and a `done` clears it, as a notify's would (only a managed session reports, never
// the field marshal), and `progress` leaves it. A `flux_push` (§ 3), only ever a top-level
// session's, sets it whether or not the push rang: the session said it needs the operator now.

export interface Latches {
  needsYou: boolean;
  crashed: boolean;
  // The crash is what set `needsYou`, so leaving it clears it.
  crashNeeds: boolean;
  // An escalation while an ask was open is what set `needsYou`, so answering it clears it.
  askNeeds: boolean;
}

export interface FoldContext {
  // It reports to a `chain` manager; `marshal` is a `chain` manager with no parent.
  routed: boolean;
  marshal: boolean;
  parent: string | undefined;
  // It was in a turn when this event came, and the operator had interrupted that turn.
  inTurn: boolean;
  interrupted: boolean;
  // It was in `waiting_user`: an ask was open.
  asking: boolean;
}

// `needsYou` set or cleared by something other than a crash or an escalated ask.
const latched = (l: Latches, needsYou: boolean): Latches => ({
  ...l,
  needsYou,
  crashNeeds: false,
  askNeeds: false,
});

// A field marshal's `info` with `needs: none` says it needs nothing now (ADR 0057), so it clears
// what its reports set; an escalated ask still open keeps its own.
const notified = (l: Latches, level: string, summary: string, c: FoldContext): Latches => {
  if (level === 'blocked') return latched(l, !c.routed);
  if (level === 'info') {
    const clears = c.marshal && l.needsYou && !l.askNeeds;
    return clears && parseReport(summary)?.needsNone === true ? latched(l, false) : l;
  }
  if (level !== 'done') return l;
  return latched(l, c.marshal && parseReport(summary)?.needsNone !== true);
};

const reported = (l: Latches, kind: string, c: FoldContext): Latches => {
  if (kind === 'blocked' || kind === 'question') return latched(l, !c.routed);
  return kind === 'done' ? latched(l, false) : l;
};

const clearedBy = (provenance: readonly string[], c: FoldContext): boolean =>
  provenance.includes('operator') ||
  (c.parent !== undefined && provenance.includes(`manager:${c.parent}`));

const escalated = (l: Latches, c: FoldContext): Latches =>
  c.asking && (!l.needsYou || l.askNeeds)
    ? { ...l, needsYou: true, crashNeeds: false, askNeeds: true }
    : latched(l, true);

const leftAsk = (l: Latches): Latches =>
  l.askNeeds ? { ...l, needsYou: false, askNeeds: false } : l;

const leftCrash = (l: Latches): Latches => ({
  ...l,
  needsYou: l.needsYou && !l.crashNeeds,
  crashed: false,
  crashNeeds: false,
});

const stateChanged = (l: Latches, state: string, c: FoldContext): Latches => {
  // Keyed on the stored marker, not on having seen the ask open: after a restart the tracker never
  // saw it, and the settle that aborts it logs `idle`.
  const was = state === 'waiting_user' ? l : leftAsk(l);
  if (state === 'running' || state === 'waiting_user') return was.crashed ? leftCrash(was) : was;
  if (state !== 'ended' || !c.inTurn || c.interrupted) return was;
  const crashNeeds = !was.needsYou && !c.routed;
  return { ...was, needsYou: was.needsYou || crashNeeds, crashed: true, crashNeeds };
};

export const attentionFold = (l: Latches, event: KnownEvent, c: FoldContext): Latches => {
  if (event.type === 'notify') return notified(l, event.payload.level, event.payload.summary, c);
  if (event.type === 'report') return reported(l, event.payload.kind, c);
  if (event.type === 'push') return latched(l, true);
  if (event.type === 'turn.started') {
    return clearedBy(event.payload.provenance ?? [], c) ? latched(l, false) : l;
  }
  if (event.type === 'session.state') return stateChanged(l, event.payload.state, c);
  return event.type === 'escalated' ? escalated(l, c) : l;
};
