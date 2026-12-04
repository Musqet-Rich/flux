import { fluxEvent } from '@flux/protocol';

import type { SessionRecord } from '../create-session-store.ts';
import type { Audit, ManagerControlOptions } from './manager-types.ts';

// `flux_session_read` with `brief: true` (ADR 0042 § 8): the target's state and its last report,
// its newest `flux_notify` summary flattened to one line and cut at 600 characters, so a manager
// checks a child without paying for the full digest.

const briefCap = 600;

const flat = (summary: string): string => {
  const line = summary.replaceAll(/\s*\n\s*/gu, ' ').trim();
  return line.length > briefCap
    ? `${line.slice(0, briefCap)}… (${String(line.length - briefCap)} more characters)`
    : line;
};

export const briefRead = (
  options: ManagerControlOptions,
  target: SessionRecord,
  audit: Audit,
): { digest: string; count: number } => {
  const event = options.log.lastOfType(target.session, 'notify');
  const known = event !== null && fluxEvent.isKnown(event) && event.type === 'notify';
  const report = known
    ? `last report (${event.payload.level}, seq ${String(event.seq)}): ${flat(event.payload.summary)}`
    : 'no report yet';
  audit(target.session, 'read', known ? 'read its last report' : 'read: no report yet');
  return { digest: `${target.session} is ${target.state}; ${report}`, count: known ? 1 : 0 };
};
