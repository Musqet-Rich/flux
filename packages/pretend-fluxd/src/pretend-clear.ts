import type { SessionState } from '@flux/protocol';

import type { Draft } from './pretend-log.ts';
import type { PretendSessions } from './pretend-sessions.ts';

interface Clearing {
  // Of the history that begins.
  readonly id: string;
  readonly state: (change: Partial<SessionState>) => Draft;
}

const text =
  'The context was cleared. The agent begins anew here, and no longer knows what is above this line.';

// "Clear the context" (4-session-life, 3.9). Nothing if that is not possible: something runs, or there
// is nothing to clear.
export const pretendClear = (
  sessions: PretendSessions,
  session: string,
  { id, state }: Clearing,
): Draft[] | undefined => {
  const { doing, turn, background, history, why } = sessions.state(session) ?? {};
  const isAtWork = doing !== 'none' || (background ?? []).length > 0;
  if (isAtWork || !turn || turn.id === history?.after) return undefined;
  return [
    { kind: 'note', session, ...sessions.owner(session), body: { text, history: id } },
    state({
      history: { id, after: turn.id },
      context: null,
      contextCompacted: null,
      compactAt: null,
      ...(why === 'context_full' && { run: 'finished', why: null }),
    }),
  ];
};
