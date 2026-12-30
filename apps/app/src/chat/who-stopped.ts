import type { Entry, KnownEntry } from '@flux/protocol';
import { stamps } from '@flux/protocol';

import type { Doer } from './chat-item.ts';
import { isKnown } from './is-known.ts';

export interface WhoStopped {
  by: Doer;
  // Who had the session go on after it, if anybody did.
  startedBy: Doer | undefined;
  // By a message, which stands in the chat and says so itself.
  isByMessage: boolean;
}

type Command = Extract<KnownEntry, { kind: 'command' }>;
type Start = Pick<WhoStopped, 'startedBy' | 'isByMessage'> & { stamp: number };

const prefix = 'session:';

// An app is the operator.
const doerOf = (by: string): Doer =>
  by.startsWith(prefix) ? { session: by.slice(prefix.length) } : 'operator';

const turnOf = ({ body: { args } }: Command): unknown =>
  typeof args === 'object' && args !== null
    ? Object.entries(args).find(([name]) => name === 'turn')?.[1]
    : undefined;

const refusedOf = (beside: readonly KnownEntry[]): ReadonlySet<string> =>
  new Set(
    beside.flatMap((one) =>
      one.kind === 'command.result' && one.body.state === 'refused' ? [one.body.id] : [],
    ),
  );

const byCommands = (all: readonly Command[], refused: ReadonlySet<string>): Start[] =>
  all.flatMap(({ body, stamp }) =>
    body.name === 'session.stop' || refused.has(body.id)
      ? []
      : [{ startedBy: doerOf(body.by), isByMessage: false, stamp }],
  );

// Flux goes on only once somebody let it, and a message that is only to be known starts nothing.
const byMessages = (entries: readonly Entry[], isToKnow: (id: string) => boolean): Start[] =>
  entries.flatMap((one) => {
    if (!isKnown(one) || one.kind !== 'msg.user') return [];
    const { id, from } = one.body;
    return from === 'flux' || isToKnow(id)
      ? []
      : [{ startedBy: doerOf(from), isByMessage: true, stamp: one.stamp }];
  });

// The turns that the operator stopped as well, but second, so that it was refused. Not one that they had go
// on before that: then this Stop only came late.
const theirsToo = (
  stops: readonly Command[],
  starts: readonly Start[],
  refused: ReadonlySet<string>,
): ReadonlySet<unknown> => {
  const isLate = (late: Command): boolean => {
    const first = stops.find((one) => turnOf(one) === turnOf(late) && !refused.has(one.body.id));
    return starts.some(
      ({ startedBy, stamp }) =>
        startedBy === 'operator' && stamp > (first?.stamp ?? late.stamp) && stamp < late.stamp,
    );
  };
  return new Set(
    stops
      .filter(({ body }) => refused.has(body.id) && doerOf(body.by) === 'operator')
      .filter((one) => !isLate(one))
      .map((one) => turnOf(one)),
  );
};

// Who stopped each turn that somebody stopped, and who had the session go on after that. It stands in no
// field and is worked out from what was asked of the session (6-director, 3.3). Nothing for a turn of
// which that is not known.
//
// A manager and the operator may both stop one turn. The second Stop finds nothing to stop and is
// refused, but the operator wanted it all the same, and that counts.
export const whoStopped = (
  entries: readonly Entry[],
  beside: readonly KnownEntry[],
  isToKnow: (id: string) => boolean,
): ReadonlyMap<string, WhoStopped> => {
  const commands = beside.filter((one) => one.kind === 'command').toSorted(stamps.byForce);
  if (commands.length === 0) return new Map();
  const refused = refusedOf(beside);
  const stops = commands.filter(({ body }) => body.name === 'session.stop');
  const starts = [...byCommands(commands, refused), ...byMessages(entries, isToKnow)].toSorted(
    (a, b) => a.stamp - b.stamp,
  );
  const theirs = theirsToo(stops, starts, refused);
  return new Map(
    stops.flatMap((stop): [string, WhoStopped][] => {
      const turn = turnOf(stop);
      if (typeof turn !== 'string' || refused.has(stop.body.id)) return [];
      const start = starts.find(({ stamp }) => stamp > stop.stamp);
      const by = theirs.has(turn) ? 'operator' : doerOf(stop.body.by);
      return [
        [turn, { by, startedBy: start?.startedBy, isByMessage: start?.isByMessage ?? false }],
      ];
    }),
  );
};
