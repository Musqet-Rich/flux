import type { LogStore } from '../log/log-store.ts';
import type { NewReports } from './new-reports.ts';
import { reportWeight } from './report-weight.ts';
import type { ReportEntry } from './reports-of.ts';
import { underWay } from './under-way.ts';

// As in a wake.
const mostOthers = 20;

export interface HandoverNews {
  // All that this manager was not given, by their sessions, also what a former Director was given.
  readonly notGiven: ReadonlyMap<string, readonly ReportEntry[]>;
  // The ids of those among them that nobody was given.
  readonly fresh: ReadonlySet<string>;
  // Of those that a former Director is being given right now, and may not read.
  readonly onTheirWay: ReadonlySet<string>;
  // All that are on their way, and of the fresh ones those that may be shown: all that need somebody, and
  // 20 of the others.
  readonly toShow: NewReports;
}

const bySession = (all: readonly ReportEntry[]): Map<string, ReportEntry[]> =>
  Map.groupBy(all, ({ session }) => session ?? '');

// `isAlone`: nothing else in the same message brings reports. If something does, the fresh ones are its.
export const handoverNews = (
  log: LogStore,
  { notGiven, fresh }: Record<'notGiven' | 'fresh', ReturnType<LogStore['reportsNotGiven']>>,
  former: readonly string[],
  isAlone: boolean,
): HandoverNews => {
  const waiting = [...fresh.all()];
  const first = waiting.filter(({ body }) => reportWeight.needsSomebody(body));
  const others = waiting.filter(({ body }) => !reportWeight.needsSomebody(body));
  const all = isAlone ? [...first, ...others.slice(0, mostOthers)] : [];
  const ofSessions = bySession([...notGiven.all()]);
  const onTheirWay = underWay(log, former, ofSessions);
  const theirs = [...ofSessions.values()].flat().filter(({ body }) => onTheirWay.has(body.id));
  return {
    notGiven: ofSessions,
    onTheirWay,
    fresh: new Set(waiting.map(({ body }) => body.id)),
    toShow: bySession([...theirs, ...all]),
  };
};
