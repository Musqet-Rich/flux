import type { Report, SessionRow } from '@flux/protocol';
import { ids } from '@flux/protocol';

import { timeAgo } from '../time-ago.ts';
import type { Part } from './fit-parts.ts';
import type { Reader } from './reader.ts';
import { type ReportEntry, reportsOf } from './reports-of.ts';
import { setApart } from './set-apart.ts';

const whom = { none: 'nobody', manager: 'its manager', operator: 'the operator' };

interface TeamReport {
  readonly id: string;
  readonly body: Report;
  // By the clock of this box.
  readonly at: number;
  // Whether its manager had it already, or is not to be given it.
  readonly isGiven: boolean;
}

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
// None is new of a session that reports to somebody else, as it is not this manager's to be given.
export const memberReports = (
  reader: Reader,
  { session }: Pick<SessionRow, 'session'>,
): ReportPart[] => {
  const { log, news } = reader;
  const toShow = (all: readonly ReportEntry[], isGiven: boolean): ReportPart[] =>
    all.map(({ body, log: from, time }) => {
      const at = log.toOurs(ids.boxOf(from), time);
      const report = { id: body.id, body, at, isGiven };
      return { session, report, text: words(reader, report), rank: rankOf(report), at };
    });
  const isNew = news.get(session) ?? [];
  return isNew.length > 0 ? toShow(isNew, false) : toShow(reportsOf(log, session).slice(-1), true);
};
