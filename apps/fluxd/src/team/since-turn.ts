import type { LogStore } from '../log/log-store.ts';

type Log = Pick<LogStore, 'commandsTo' | 'turns' | 'values'>;
type TurnEnd = ReturnType<LogStore['turns']>[number];
type Command = ReturnType<LogStore['commandsTo']> extends Iterable<infer One> ? One : never;

// Most who ask mean the last turn, and its end and the one before it are all that is needed then.
const first = 2;
const more = 4;

// The ends of the turns of a session, the newest first. Read only as far back as somebody goes.
const endsBack = (log: Pick<Log, 'turns'>, session: string): Iterable<TurnEnd> => ({
  *[Symbol.iterator]() {
    let from = 0;
    for (let count = first; ; count *= more) {
      const ends = log.turns(session, count);
      yield* ends.toReversed().slice(from);
      if (ends.length < count) return;
      from = count;
    }
  },
});

// Who writes for a session: a fluxd, as each start of one has a log of its own, and as its owner of this term.
type Writer = Pick<TurnEnd, 'log' | 'term'>;

// The one that runs this turn now, so that its end is in no log yet.
const runningIn = (log: Log, session: string, turn: string): Writer | undefined => {
  const [state] = log.values('session.state', session);
  const { doing, turn: last } = state?.body ?? {};
  return last?.id === turn && (doing === 'turn' || doing === 'stop') ? state : undefined;
};

// The end of this turn, and when it began: once the same one had ended the one before it. What another box
// wrote says nothing of that, as it may not have known yet that the session was taken from it. Nor does what
// this box wrote in an earlier term, for the same reason.
const around = (
  log: Log,
  session: string,
  turn: string,
): { ends: readonly TurnEnd[]; begun: number } => {
  const ends: TurnEnd[] = [];
  let by = runningIn(log, session, turn);
  for (const end of endsBack(log, session)) {
    if (end.body.turn === turn) {
      ends.push(end);
      by ??= end;
    } else if (end.log === by?.log && end.term === by.term) return { ends, begun: end.stamp };
  }
  return { ends, begun: 0 };
};

// Every command to this session since this turn began, the newest first. Nobody can ask for a Stop of it before
// that, as its id is made only then.
const commands = (log: Log, session: string, turn: string): Iterable<Command> => ({
  *[Symbol.iterator]() {
    const { begun } = around(log, session, turn);
    // They go by their stamps, as none has a term.
    for (const one of log.commandsTo(session)) {
      if (one.stamp <= begun) return;
      yield one;
    }
  },
});

const wasStopped = (log: Log, session: string, turn: string): boolean =>
  around(log, session, turn).ends.some(({ body }) => body.how === 'stopped');

export const sinceTurn = { ends: endsBack, commands, wasStopped };
