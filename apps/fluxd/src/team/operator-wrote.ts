import type { KnownEntry } from '@flux/protocol';
import { stamps } from '@flux/protocol';

import { firstOf } from '../first-of.ts';
import type { LogStore } from '../log/log-store.ts';

type ReportEntry = Extract<KnownEntry, { kind: 'report' }>;

// Whether a message of the operator came between the report before this one and this one.
export const operatorWrote = (log: LogStore, session: string, one: ReportEntry): boolean => {
  const [before] = log.newest('report', session, one);
  const message = firstOf(
    log.newest('msg.user', session, one),
    (other) =>
      other.body.from === 'operator' ||
      (before !== undefined && stamps.inSession(other, before) < 0),
  );
  if (!message) return false;
  return before === undefined || stamps.inSession(message, before) > 0;
};
