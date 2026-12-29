import { sessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { turnEntries } from './turn-entries.ts';
import { writeEntries } from './write-entries.ts';

// What an agent had left running in this session was ended, and none is here to say so.
export const backgroundGone = (parts: SessionParts, session: string): void => {
  const log = sessionLog(parts, session);
  if (!log.isOurs() || log.isDeleted() || !log.state()?.background) return;
  writeEntries(parts, [...turnEntries.lost(log), turnEntries.background(log, [])]);
};
