import type { SessionRecord } from '../create-session-store.ts';
import type { ManagerControlOptions } from './manager-types.ts';
import { readTurn } from './read-turn.ts';

// The writes a session wait's target (wait-target.ts) has been sent but not yet run (ADR 0046 § 1),
// one line each, empty when there are none: held while it saves its notes and compacts (ADR 0042 §
// 20), queued behind the running turn, or waiting for a turn when none runs. They are exactly what
// `flux_session_read` names (read-turn.ts, over the supervisor's `inFlight()`), so the two tools
// never disagree. A write the agent was sent while idle starts its turn at once and shows as the
// session running, so a send's own write counts as pending from the moment the send returns.
const pendingOf = (options: ManagerControlOptions, target: SessionRecord): string[] =>
  readTurn.of(options, target).pending.map((w) => readTurn.waitingLine(w));

export const waitPending: { of: typeof pendingOf } = { of: pendingOf };
