import type { QueueItem } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { ReportEntry } from './reports-of.ts';

type Names = NonNullable<QueueItem['reports']>;

// Whether these names deal with the one at this place among all of its session.
const covers = (names: Names, its: readonly string[], at: number): boolean =>
  names.some(({ id, upTo }) => id === its[at] || (upTo === true && its.lastIndexOf(id) > at));

// The ids of the reports that a former Director is being given right now, by a turn that has not ended. It
// may come back unread, and then nobody was told of them. `all`: by their sessions, the oldest first.
export const underWay = (
  log: LogStore,
  former: readonly string[],
  all: ReadonlyMap<string, readonly ReportEntry[]>,
): ReadonlySet<string> => {
  const running = former.flatMap((one) => {
    const { doing = 'none', turn } = log.values('session.state', one)[0]?.body ?? {};
    return doing === 'none' || !turn ? [] : [turn.id];
  });
  // Most often there is none, and then no queue is read.
  if (running.length === 0) return new Set();
  const given = former
    .flatMap((one) => log.values('queue', one))
    .filter(({ body }) => body.status === 'given')
    .map(({ body }) => ({
      names: body.reports ?? [],
      isRunning: running.includes(body.turn ?? ''),
    }));
  const namesOf = (isRunning: boolean): Names =>
    given.filter((one) => one.isRunning === isRunning).flatMap(({ names }) => names);
  const [now, before] = [namesOf(true), namesOf(false)];
  return new Set(
    [...all.values()].flatMap((reports) => {
      const its = reports.map(({ body }) => body.id);
      return its.filter((_id, at) => covers(now, its, at) && !covers(before, its, at));
    }),
  );
};
