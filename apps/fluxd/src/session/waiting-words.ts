import type { SessionRow } from '@flux/protocol';

import type { ToolPlace } from './flux-tool.ts';
import { sendTargets } from './send-targets.ts';

// What waits for a session, whose it is, and what its manager can do about it. What the operator sent is
// not the manager's to take back: `then` says what to do in place of that.
export const waitingWords = (
  place: ToolPlace,
  { session }: Pick<SessionRow, 'session'>,
  then: string,
): string => {
  const waiting = place.store.queue(session).map(({ body }) => body);
  const orders = waiting.filter(({ from }) => from.startsWith('session:')).map(({ id }) => id);
  const others = waiting.length - orders.length;
  // One that the operator stopped is not to go on because its manager wants something else of it.
  const orWork = sendTargets.isStopped(place, session) ? '' : ', or let it work on them first';
  return [
    'Messages wait for it.',
    ...(orders.length === 0
      ? []
      : [`Of its managers: ${orders.join(', ')}. Withdraw them with flux_send${orWork}.`]),
    ...(others === 0
      ? []
      : [`Of the operator or of Flux: ${String(others)}. You cannot withdraw these, so ${then}`]),
  ].join(' ');
};
