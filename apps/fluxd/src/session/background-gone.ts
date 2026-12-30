import { backgroundEntry } from './background-entry.ts';
import { leftOpen } from './left-open.ts';
import { sessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { turnEntries } from './turn-entries.ts';
import { writeEntries } from './write-entries.ts';

// What an agent had left running in this session was ended, and none is here to say so.
export const backgroundGone = (parts: SessionParts, session: string): void => {
  const log = sessionLog(parts, session);
  if (!log.isOurs() || log.isDeleted() || !log.state()?.background) return;
  // The one that closes this turn also tells the agent what is gone.
  const { turn, given } = leftOpen(log);
  if (turn || given.length > 0) return;
  writeEntries(parts, [...turnEntries.lost(log), backgroundEntry(log, [])]);
};
