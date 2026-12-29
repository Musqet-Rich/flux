import { sessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { writeEntries } from './write-entries.ts';

const why = 'no_agent';

// Nothing on this box runs the agent of this session. Its messages stay in the queue until fluxd
// starts with one that does, and until then the session says why they wait.
export const sayNoAgent = (parts: SessionParts, session: string): void => {
  const log = sessionLog(parts, session);
  if (!log.isOurs() || log.isDeleted() || log.waiting().length === 0) return;
  if (log.state()?.why === why) return;
  writeEntries(parts, [log.change({ run: 'needs_you', why })]);
};
