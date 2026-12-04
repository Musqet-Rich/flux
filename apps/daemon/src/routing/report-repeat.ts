// ADR 0042 § 19's repeat rule, pure. Once a session's question (a `needs:` other than `none`, a
// trailing question, or a `blocked`) has been routed or pushed, any later one from it is a repeat,
// whatever its wording, until a send or answer reaches it from the operator or an in-scope
// manager, or the operator sends to or answers one of its descendants. A repeat is digest and
// pushes nothing, so a manager restating a decision still waiting on a human doesn't re-wake the
// chain on every wake, and LLM rewording doesn't defeat § 11's identical-entry check.

// Who a send or answer came from, and whom it reached, relative to the session being judged.
export interface Reach {
  source: 'operator' | 'manager' | 'wake' | 'self';
  // The manager's § 2 scope still covered the session (ignored for other sources).
  inScope: boolean;
  // Reached the session itself, or one of its descendants.
  target: 'session' | 'descendant';
}

export interface RepeatInput {
  question: 'blocked' | 'needs' | 'trailing';
  // The session is a `chain` manager. A captain's `blocked` always keeps its own wake (§ 6).
  chainManager: boolean;
  // Seq of the session's last question that was routed or pushed, and of the last send or answer
  // that cleared it (see `clears`); null when there has been none.
  raisedAt: number | null;
  clearedAt: number | null;
  // For a `chain` manager: the wake that started this turn carried a new, non-repeat question
  // from below, so a second question is never buried under the first.
  wakeCarriedNewQuestion: boolean;
}

export interface RepeatVerdict {
  repeat: boolean;
  // Whether this question counts as a new question from below for its parent's exception. A
  // captain's `blocked` counts only if a send or answer reached it since its last one (for a
  // captain, the caller passes its last `blocked` as `raisedAt`).
  newFromBelow: boolean;
}

// A `self` send (a `/compact`) and a daemon wake never clear; a manager clears only its own send
// to the session while in scope; the operator clears with a send to the session or below it.
const clears = (reach: Reach): boolean => {
  if (reach.source === 'operator') return true;
  return reach.source === 'manager' && reach.inScope && reach.target === 'session';
};

const pending = (input: Pick<RepeatInput, 'raisedAt' | 'clearedAt'>): boolean =>
  input.raisedAt !== null && (input.clearedAt === null || input.clearedAt < input.raisedAt);

const judge = (input: RepeatInput): RepeatVerdict => {
  const open = pending(input);
  if (input.question === 'blocked' && !input.chainManager) {
    return { repeat: false, newFromBelow: !open };
  }
  const repeat = open && !(input.chainManager && input.wakeCarriedNewQuestion);
  return { repeat, newFromBelow: !repeat };
};

export const reportRepeat: {
  clears: typeof clears;
  pending: typeof pending;
  judge: typeof judge;
} = { clears, pending, judge };
