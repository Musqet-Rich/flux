import type { Draft } from '../log/log-store.ts';
import { haltReport } from './halt-report.ts';
import type { SessionParts } from './session-parts.ts';

// The only way entries are written here: all of them or none, and only then is anybody told. So no
// session can come to a halt without a report to whoever manages it. `goesOn`: a session whose turn
// ends here goes on by itself.
export const writeEntries = (
  { log, live }: Pick<SessionParts, 'log' | 'live'>,
  drafts: readonly Draft[],
  goesOn = false,
): void => {
  const report = haltReport(log, drafts, goesOn);
  const entries = log.append(report ? [report, ...drafts] : drafts).map(({ text }) => text);
  live({ topic: 'entries', data: { entries } });
};
