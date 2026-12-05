import type { SessionSummary } from '@flux/protocol';

import { accountColumns } from '../account/account-columns.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { managerAsks } from '../manager-asks.ts';
import type { FleetFilter } from './fleet-filter.ts';
import { fleetScope } from './fleet-scope.ts';
import type { ManagerControlOptions } from './manager-types.ts';
import { sessionContext } from './session-context.ts';

const held = (options: ManagerControlOptions, session: string): { held?: string } => {
  const kind = options.holds?.kind(session) ?? null;
  return kind === null ? {} : { held: kind };
};

// The session's last report with its kind (ADR 0046 § 2), so one list call replaces a read per
// session; nothing for a session that has never reported.
const lastReportOf = (
  options: ManagerControlOptions,
  session: string,
): { lastReport?: unknown } => {
  const report = options.lastReports?.get(session) ?? null;
  return report === null ? {} : { lastReport: report };
};

const row = (options: ManagerControlOptions, s: SessionSummary): unknown =>
  Object.assign(
    {
      session: s.session,
      title: s.title,
      harness: s.harness,
      state: s.state,
      repo: s.repo,
      branch: s.branch,
      // Listed only when asked for (ADR 0046 § 4), and marked so on its line.
      ...(s.archived === true ? { archived: true } : {}),
      asks: managerAsks.listed(options.asks, s.session),
      ...lastReportOf(options, s.session),
      // The operator hold (§ 5), `send` or `interrupt`: a send, close or answer is refused.
      ...held(options, s.session),
    },
    sessionContext.of(s),
    accountColumns.copy(s),
  );

// Each session's open asks (ADR 0042 § 9), last report (ADR 0046 § 2) and context (§ 20) ride
// along, so a manager sees who is waiting, who finished and who is growing, with the Claude
// account each runs on and that account's usage. Which sessions are listed, and how many the
// scope hid (the caller's children by opener or parent, by default or with `children: true`, or
// the whole fleet with `all: true`), is fleet-scope.ts's call.
export const listFleet = async (
  options: ManagerControlOptions,
  caller: SessionRecord,
  filter: FleetFilter,
): Promise<unknown> => {
  const { shown, hidden, hiddenArchived } = await fleetScope(options, caller, filter);
  return { sessions: shown.map((s) => row(options, s)), hidden, hiddenArchived };
};
