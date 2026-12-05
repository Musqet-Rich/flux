import type { FluxSettings } from '@flux/protocol';

import type { PushMessage } from './create-notifier.ts';

// How the context tracker tells the phone (ADR 0042 § 20). A push goes out at once, or is folded
// into the session's next idle push as a line of it, so an operator sitting in the exchange hears
// once. A folded line forces that idle push even with idle pushes off, as long as any of the
// three notify toggles is on; with all three off nothing is pushed or folded.

export interface IdleNote {
  text: string;
  // Sent even when idle pushes are off: it carries a push that was folded into it.
  force: boolean;
}

export interface PushState {
  settings: { get: () => FluxSettings };
  push: ((message: PushMessage) => Promise<void>) | null;
  notes: Map<string, IdleNote>;
}

export type Outcome = 'pushed' | 'folded' | 'none';

const anyToggle = (flux: FluxSettings): boolean =>
  flux.notifyOnAsk || flux.notifyOnIdle || flux.notifyOnDone;

const thousands = (n: number): string => `${Math.round(n / 1000)}k`;

const note = (s: PushState, session: string, text: string, force: boolean): void => {
  const before = s.notes.get(session);
  s.notes.set(session, {
    text: before === undefined ? text : `${before.text} ${text}`,
    force: force || (before?.force ?? false),
  });
};

// A red crossing from a reading: pushed once, unless every toggle is off or the operator is at
// the session, whose mark tells them. Either way the turn's idle push names it, if it is sent: it
// replaces the red push on the lock screen, so it must say it too.
const crossing = (
  s: PushState,
  session: string,
  tokens: number,
  red: number,
  operator: boolean,
): Outcome => {
  const flux = s.settings.get();
  if (flux.notifyOnIdle) note(s, session, `Context is ${thousands(tokens)} tokens (red).`, false);
  if (!anyToggle(flux)) return 'none';
  if (operator) return flux.notifyOnIdle ? 'folded' : 'none';
  const summary = `Context is ${thousands(tokens)} tokens, past the ${thousands(red)} red line. Compact or clear the session.`;
  void s.push?.({ session, type: 'context-red', summary });
  return 'pushed';
};

// A nudge sequence's bad result (its compaction failed, or left the session red): pushed as
// `context-red` whatever the level, the type naming the urgency, or folded when `fold` says the
// turn that ends the exchange will push anyway.
const sequence = (s: PushState, session: string, summary: string, fold: boolean): Outcome => {
  if (!anyToggle(s.settings.get())) return 'none';
  if (fold) {
    note(s, session, summary, true);
    return 'folded';
  }
  void s.push?.({ session, type: 'context-red', summary });
  return 'pushed';
};

// How the session's process went, for a note waiting on its idle push: a nudge sequence carries
// on past it (the idle push will come), it crashed or ran past a step's limit with nobody causing
// it, or someone caused it (an interrupt, restart, clear, archive or close).
export type ExitEnd = 'carries' | 'crash' | 'caused';

// The session's process exited (create-context-tracker.ts `exited`). A folded push is kept when
// the sequence carries on, pushed on its own after a crash, and dropped with the rest after an end
// someone caused, who knows already. True when a folded push went on its own.
const exited = (s: PushState, session: string, end: ExitEnd): boolean => {
  const pending = s.notes.get(session);
  if (pending === undefined || (pending.force && end === 'carries')) return false;
  s.notes.delete(session);
  if (!pending.force || end !== 'crash') return false;
  void s.push?.({ session, type: 'context-red', summary: pending.text });
  return true;
};

const failed = (cause: string, tokens: number): string =>
  `Compaction failed (${cause}). Context is ${thousands(tokens)} tokens.`;

const stillRed = (tokens: number): string =>
  `Still red after compacting: context is ${thousands(tokens)} tokens.`;

export const contextPushes: {
  crossing: typeof crossing;
  sequence: typeof sequence;
  exited: typeof exited;
  failed: typeof failed;
  stillRed: typeof stillRed;
  thousands: typeof thousands;
} = { crossing, sequence, exited, failed, stillRed, thousands };
