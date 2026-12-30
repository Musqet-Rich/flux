import type { QueueItem } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';

export interface DueMessages {
  // Those that may be given now, in order.
  readonly due: readonly QueueItem[];
  // Since when what is behind one goes ahead of it, as its files are late: the last time that it began.
  readonly lateSince: number | undefined;
}

// For so long without a part of its files a message keeps its place, and what is behind it waits as
// well. It is V2's time for one file.
const patience = 10 * 60 * 1000;

// Of what waits in a session. A message whose files are not all here is never given. What was said
// after it waits too, as it may be about that file, but not for ever. "Carry on" goes before all.
export const dueMessages = (
  { log, attachments, now }: Pick<SessionParts, 'log' | 'attachments' | 'now'>,
  { session }: SessionLog,
): DueMessages => {
  const due: QueueItem[] = [];
  let lateSince: number | undefined;
  let isHeldUp = false;
  for (const { body, time } of log.queue(session)) {
    if (body.status !== 'waiting') continue;
    const missing = (body.message?.attachments ?? []).filter(
      (one) => attachments.path(one) === undefined,
    );
    if (missing.length === 0) {
      if (!isHeldUp || fluxItem.isOfItsWork(body)) due.push(body);
      continue;
    }
    const last = Math.max(time, ...missing.map((one) => attachments.at(one)));
    if (last + patience <= now()) lateSince = Math.max(last + patience, lateSince ?? 0);
    else isHeldUp = true;
  }
  return { due, lateSince };
};
