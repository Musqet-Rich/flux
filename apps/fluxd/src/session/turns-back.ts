import type { TurnEnded } from '@flux/protocol';
import { stamps } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { sinceTurn } from '../team/since-turn.ts';

type TurnEnd = ReturnType<LogStore['turns']>[number];

export interface TurnBack {
  readonly turn: TurnEnded;
  // Of its report: nothing if there is none, and `null` if it is the agent's.
  readonly code: string | null | undefined;
}

// Those that this gives, each asked for only once, however often somebody goes through them.
const kept = <T>(all: Iterable<T>): Iterable<T> => {
  const rest = all[Symbol.iterator]();
  const known: T[] = [];
  return {
    *[Symbol.iterator]() {
      for (let at = 0; ; at += 1) {
        if (at === known.length) {
          const next = rest.next();
          if (next.done === true) return;
          known.push(next.value);
        }
        yield* known.slice(at, at + 1);
      }
    },
  };
};

// The one that the same fluxd had ended before this one, as its owner of the same term. Reports of this turn
// are newer than that.
const before = (ends: Iterable<TurnEnd>, end: TurnEnd): TurnEnd | undefined => {
  let isPast = false;
  for (const one of ends) {
    if (isPast && one.log === end.log && one.term === end.term && one.body.turn !== end.body.turn)
      return one;
    isPast ||= one === end;
  }
  return undefined;
};

// The turns of a session and what was reported of each, the newest first. Read only as far back as somebody
// goes: over a month there are more than a thousand.
export const turnsBack = (
  log: Pick<LogStore, 'turns' | 'newest'>,
  session: string,
): Iterable<TurnBack> => {
  const ends = kept(sinceTurn.ends(log, session));
  const reports = kept(log.newest('report', session));
  const codeOf = (end: TurnEnd): TurnBack['code'] => {
    let begin: TurnEnd | null | undefined;
    for (const one of reports) {
      if (one.body.turn === end.body.turn) return one.body.code ?? null;
      // Looked for only now: of the first turn after a start of fluxd there is none, and all are read for that.
      if (begin === undefined) begin = before(ends, end) ?? null;
      if (begin && stamps.inSession(one, begin) < 0) return undefined;
    }
    return undefined;
  };
  return {
    *[Symbol.iterator]() {
      for (const end of ends) yield { turn: end.body, code: codeOf(end) };
    },
  };
};
