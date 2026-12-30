import type { RefusedCode } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { PretendSessions } from './pretend-sessions.ts';

// Why the context of a session cannot be cleared for an order, as a real box judges it (6-director, 3.2).
export const whyNotFresh = (
  sessions: Pick<PretendSessions, 'state' | 'waiting'>,
  session: string,
): RefusedCode | undefined => {
  const { doing = 'none', background, pullRequests } = sessions.state(session) ?? {};
  if (doing !== 'none' || (background ?? []).length > 0) return 'in_turn';
  if (sessions.waiting(session).some(({ body }) => !fluxItem.isOfItsWork(body))) {
    return 'messages_wait';
  }
  return pullRequests?.some(({ state }) => state === 'open') === true
    ? 'pull_request_open'
    : undefined;
};
