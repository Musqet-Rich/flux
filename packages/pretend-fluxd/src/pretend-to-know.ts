import type { QueueItem } from '@flux/protocol';

import type { PretendSessions } from './pretend-sessions.ts';

const most = 20;
const longest = 24 * 60 * 60_000;

export interface ToKnow {
  due: QueueItem[];
  // Too old, or more than its agent is to get.
  old: QueueItem[];
}

// The orders that a session is only to know, sorted as a real box does it (6-director, 3.2). `coming`: so
// many more are written right after this.
export const pretendToKnow = (
  sessions: Pick<PretendSessions, 'toKnow' | 'sentAt'>,
  session: string,
  now: number,
  coming = 0,
): ToKnow => {
  const all = sessions.toKnow(session).map(({ body }) => body);
  const due = all.filter(({ id }) => sessions.sentAt(id) >= now - longest).slice(coming - most);
  return { due, old: all.filter((one) => !due.includes(one)) };
};
