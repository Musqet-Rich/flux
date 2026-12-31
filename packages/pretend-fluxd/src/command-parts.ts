import type { Clock } from './clocks.ts';
import type { Draft, PretendLog } from './pretend-log.ts';
import type { PretendPresence } from './pretend-presence.ts';
import type { PretendRunner } from './pretend-runner.ts';
import type { PretendSessions } from './pretend-sessions.ts';

// What it takes to act on a command.
export interface CommandParts {
  log: PretendLog;
  sessions: PretendSessions;
  runner: PretendRunner;
  clock: Clock;
  presence: PretendPresence;
  write: (drafts: readonly Draft[]) => void;
}
