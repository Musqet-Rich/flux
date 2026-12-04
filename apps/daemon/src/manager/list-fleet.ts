import { managerAsks } from '../manager-asks.ts';
import type { ManagerControlOptions } from './manager-types.ts';
import { sessionContext } from './session-context.ts';

// Each session's open asks (ADR 0042 § 9) and context (§ 20) ride along, so a manager sees who
// is waiting and who is growing.
export const listFleet = (options: ManagerControlOptions): unknown => ({
  sessions: options.sessions.list().map((s) =>
    Object.assign(
      {
        session: s.session,
        title: s.title,
        harness: s.harness,
        state: s.state,
        repo: s.repo,
        branch: s.branch,
        asks: managerAsks.listed(options.asks, s.session),
      },
      sessionContext.of(s),
    ),
  ),
});
