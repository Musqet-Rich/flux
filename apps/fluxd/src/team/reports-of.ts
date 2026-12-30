import type { KnownEntry } from '@flux/protocol';
import { ids, stamps } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

type ReportEntry = Extract<KnownEntry, { kind: 'report' }>;
export type NamedReports = ReadonlyMap<string, { readonly upTo: boolean }>;

export interface TeamReport {
  readonly id: string;
  readonly body: ReportEntry['body'];
  // By the clock of this box.
  readonly at: number;
  // Whether its manager had it already.
  readonly isGiven: boolean;
}

// What this manager was given: a report waits until a `given` item in its queue names it (6-director, 2).
// `also`: those that it has read, and that no item names yet.
const namedTo = (
  log: Pick<LogStore, 'values'>,
  manager: string,
  also: Iterable<string> = [],
): NamedReports => {
  const named = new Map([...also].map((id) => [id, { upTo: false }]));
  const given = log.values('queue', manager).filter(({ body }) => body.status === 'given');
  for (const { id, upTo } of given.flatMap(({ body }) => body.reports ?? [])) {
    named.set(id, { upTo: upTo === true || named.get(id)?.upTo === true });
  }
  return named;
};

// The reports of a session that count, oldest first. One that is named "up to and including" has dealt
// with the earlier ones of its session as well. `all`: none is for the one that asks.
const of = (
  log: Pick<LogStore, 'values' | 'toOurs'>,
  session: string,
  named: NamedReports | 'all',
): TeamReport[] => {
  const all = log.values('report', session).toSorted(stamps.inSession);
  const last =
    named === 'all'
      ? all.length
      : all.findLastIndex(({ body }) => named.get(body.id)?.upTo === true);
  return all.map(({ body, log: from, time }, at) => ({
    id: body.id,
    body,
    at: log.toOurs(ids.boxOf(from), time),
    isGiven: at <= last || (named !== 'all' && named.has(body.id)),
  }));
};

export const reportsOf = { namedTo, of };
