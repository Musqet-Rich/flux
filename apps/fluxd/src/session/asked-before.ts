import type { LogStore } from '../log/log-store.ts';
import { openedBefore } from './opened-before.ts';
import { sentBefore } from './sent-before.ts';
import { updatedBefore } from './updated-before.ts';
import { withdrawnBefore } from './withdrawn-before.ts';

// What a manager is told of all that it had asked for in a turn that was cut (6-director, 3.2). Nothing if
// that is nothing.
export const askedBefore = (log: LogStore, session: string, turn: string): string | undefined => {
  const words = [openedBefore, sentBefore, updatedBefore, withdrawnBefore].flatMap(
    (tell) => tell(log, session, turn) ?? [],
  );
  return words.length === 0 ? undefined : words.join(' ');
};
