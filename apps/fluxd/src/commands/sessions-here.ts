import type { FreshLooks } from './fresh-looks.ts';
import type { SessionRunners } from './session-runners.ts';

// What a command to a session is done with.
export interface SessionsHere {
  // What runs a session: `of` if it had anything to do since fluxd started, and `made` in any case.
  readonly runners: Pick<SessionRunners, 'of' | 'made'>;
  readonly looks: FreshLooks;
}
