import type { SessionRow } from '@flux/protocol';

import { timeAgo } from '../time-ago.ts';
import type { Part } from './fit-parts.ts';
import type { Reader } from './reader.ts';
import { reportsOf, type TeamReport } from './reports-of.ts';
import { setApart } from './set-apart.ts';
import { team } from './team.ts';

const whom = { none: 'nobody', manager: 'its manager', operator: 'the operator' };

export interface ReportPart extends Part {
  readonly session: string;
  readonly report: TeamReport;
}

const words = ({ now }: Reader, { id, body, at, isGiven }: TeamReport): string => {
  const { kind, status, next, code } = body;
  const byFlux = typeof code === 'string' ? ', written by Flux in its place' : '';
  const news = isGiven ? '' : ', new to you';
  return [
    `Report ${id}${byFlux}, ${timeAgo(at, now)}${news}: ${kind}, needs ${whom[body.needs]}.`,
    setApart(status),
    ...(typeof next === 'string' && next !== '' ? ['Next:', setApart(next)] : []),
  ].join('\n');
};

// Those that need somebody go first, then what only informs, and last what the manager had already.
const rankOf = ({ body: { kind, needs }, isGiven }: TeamReport): number => {
  if (isGiven) return 4;
  return kind === 'question' || kind === 'blocked' || needs !== 'none' ? 2 : 3;
};

// The reports of a session that are to be shown: all that are new to the manager, or else the last one.
// Of a session that reports to somebody else it is the last, and it is not this manager's to be given.
export const memberReports = (reader: Reader, { session, reportsTo }: SessionRow): ReportPart[] => {
  const { log, manager, named } = reader;
  const isOwn = reportsTo === team.nameFor(log, manager);
  const all = reportsOf.of(log, session, isOwn ? named : 'all');
  const isNews = all.filter(({ isGiven }) => !isGiven);
  return (isNews.length > 0 ? isNews : all.slice(-1)).map((report) => ({
    session,
    report,
    text: words(reader, report),
    rank: rankOf(report),
    at: report.at,
  }));
};
