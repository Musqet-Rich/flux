import type { SessionState } from '@flux/protocol';

// When a session wait ends (wait-target.ts, ADR 0046 § 1), pure. `met` is what it waited for. Every other
// end is an early return, for something that can't happen until someone acts: the session was
// archived or ended, it asked a question, it went idle with nothing pending, or it reported the
// other of done and blocked. Null: keep waiting.

export type WaitUntil = 'idle' | 'question' | 'done' | 'blocked';

export type WaitEnd = 'met' | 'archived' | 'ended' | 'asked' | 'idle' | 'done' | 'blocked';

// How a wait ended: one of the ends above, or its deadline or caller first.
export type WaitOutcome = WaitEnd | 'timeout' | 'cancelled';

export interface WaitLook {
  until: WaitUntil;
  archived: boolean;
  state: SessionState;
  // A write held, queued or sent whose turn has not ended (wait-pending.ts).
  pending: boolean;
  // The session has an open ask.
  asking: boolean;
  // The first done or blocked report logged since the wait began, if any.
  reported: 'done' | 'blocked' | null;
}

// Idle with nothing pending: no turn runs and none is on its way.
const quiet = (look: WaitLook): boolean => look.state === 'idle' && !look.pending && !look.asking;

const reportEnd = (look: WaitLook): WaitEnd | null => {
  if (look.reported === null) return null;
  return look.reported === look.until ? 'met' : look.reported;
};

const ended = (look: WaitLook): WaitEnd | null => {
  if (look.archived) return 'archived';
  if (look.state === 'ended') return 'ended';
  if (look.until === 'idle') {
    if (quiet(look)) return 'met';
    return look.asking ? 'asked' : null;
  }
  if (look.until === 'question') {
    if (look.asking) return 'met';
    return quiet(look) ? 'idle' : null;
  }
  const report = reportEnd(look);
  if (report !== null) return report;
  if (look.asking) return 'asked';
  return quiet(look) ? 'idle' : null;
};

export const waitMet: { ended: typeof ended } = { ended };
