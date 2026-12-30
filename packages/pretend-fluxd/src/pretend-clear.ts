import type { QueueItem, SessionState } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { Draft } from './pretend-log.ts';
import type { PretendSessions } from './pretend-sessions.ts';

interface Clearing {
  // Of the history that begins.
  readonly id: string;
  readonly state: (change: Partial<SessionState>) => Draft;
  readonly item: (body: QueueItem) => Draft;
}

const text =
  'The context was cleared. The agent begins anew here, and no longer knows what is above this line.';
const notTold = 'What it was still to be told of its work before is left out.';

// "Clear the context" (4-session-life, 3.10). What Flux itself had for the agent goes with it. Nothing if
// that is not possible: something runs, or there is nothing to clear.
export const pretendClear = (
  sessions: Pick<PretendSessions, 'state' | 'owner' | 'waiting'>,
  session: string,
  { id, state, item }: Clearing,
): Draft[] | undefined => {
  const { doing, turn, background, history, why } = sessions.state(session) ?? {};
  const isAtWork = doing !== 'none' || (background ?? []).length > 0;
  if (isAtWork || !turn || turn.id === history?.after) return undefined;
  const ours = sessions.waiting(session).filter(({ body }) => fluxItem.isOfItsWork(body));
  const words = ours.length === 0 ? text : `${text} ${notTold}`;
  return [
    { kind: 'note', session, ...sessions.owner(session), body: { text: words, history: id } },
    ...ours.map(({ body }) => item({ ...body, status: 'removed', message: null })),
    state({
      history: { id, after: turn.id },
      context: null,
      contextCompacted: null,
      compactAt: null,
      afterTurn: null,
      ...(why === 'context_full' && { run: 'finished', why: null }),
    }),
  ];
};
