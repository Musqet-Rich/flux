import { accountColumns } from '../account/account-columns.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { managerAsks } from '../manager-asks.ts';
import { chainScope } from './chain-scope.ts';
import type { ManagerControlOptions } from './manager-types.ts';
import { sessionContext } from './session-context.ts';

const held = (options: ManagerControlOptions, session: string): { held?: string } => {
  const kind = options.holds?.kind(session) ?? null;
  return kind === null ? {} : { held: kind };
};

// Each session's open asks (ADR 0042 § 9) and context (§ 20) ride along, so a manager sees who
// is waiting and who is growing, with the Claude account each runs on and that account's usage.
// A general sees only its subtree (§ 2, chain-scope.ts).
export const listFleet = (options: ManagerControlOptions, caller: SessionRecord): unknown => ({
  sessions: chainScope.listed(options.sessions, caller).map((s) =>
    Object.assign(
      {
        session: s.session,
        title: s.title,
        harness: s.harness,
        state: s.state,
        repo: s.repo,
        branch: s.branch,
        asks: managerAsks.listed(options.asks, s.session),
        // The last report's `status:` (§ 17), so one list call replaces a read per child; only
        // ever set behind the chain gate.
        ...(s.lastStatus === undefined ? {} : { lastStatus: s.lastStatus }),
        // The operator hold (§ 5), `send` or `interrupt`: a send, close or answer is refused.
        ...held(options, s.session),
      },
      sessionContext.of(s),
      accountColumns.copy(s),
    ),
  ),
});
