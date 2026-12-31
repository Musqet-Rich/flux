import type { KnownEntry } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { sinceTurn } from './since-turn.ts';

type Command = Extract<KnownEntry, { kind: 'command' }>;

export interface WhoStopped {
  // The latest that somebody did: stopped it, or had it go on after that.
  readonly did: 'stopped' | 'started';
  // The operator, or the id of a session.
  readonly by: string;
  // When it was asked for, by the clock of this box.
  readonly at: number;
}

const operator = 'operator';

// An app is the operator.
const byOf = ({ body: { by } }: Command): string =>
  by.startsWith('session:') ? by.slice('session:'.length) : operator;

const fieldIn = (args: unknown, name: string): unknown =>
  typeof args === 'object' && args !== null
    ? Object.entries(args).find(([key]) => key === name)?.[1]
    : undefined;

const isStart = ({ body: { name, args } }: Command): boolean =>
  name === 'session.continue' ||
  name === 'queue.now' ||
  (name === 'session.send' && fieldIn(args, 'onlyToKnow') !== true);

const isStop = ({ body }: Command): boolean => body.name === 'session.stop';

const turnOf = ({ body }: Command): unknown => fieldIn(body.args, 'turn');

type Log = Pick<LogStore, 'commandsTo' | 'queueItem' | 'results' | 'toOurs' | 'turns' | 'values'>;

const wasRefused = (log: Log, { body }: Command): boolean =>
  log.results(body.id).some((one) => one.body.state === 'refused');

// Withdrawn or removed before its agent got it, so nothing came of it. But it also lets go of what was
// held, and if its agent got one of those, the session has gone on.
const isTakenBack = (log: Log, session: string, { body, stamp }: Command): boolean =>
  log.queueItem(session, body.id)?.body.status === 'removed' &&
  !log
    .values('queue', session)
    .some((one) => one.body.status === 'given' && one.body.from !== 'flux' && one.stamp > stamp);

// Who stopped a session, or had it go on since. It stands in no field and is worked out from what was
// asked of the session (6-director, 3.3). Nothing if nobody did either. `stopping`: a turn whose end as
// stopped is only being written.
//
// The operator's Stop holds until such a start, so no manager lifts it by a Stop of its own.
// A manager and the operator may both stop one turn. The second Stop finds nothing to stop and is
// refused. The operator's counts all the same, however that turn ended, or that manager could start it
// again. Not if the operator has had it go on in between: then it only came late.
export const whoStopped = (
  log: Log,
  session: string,
  stopping?: string,
): WhoStopped | undefined => {
  const last = (did: WhoStopped['did'], command: Command): WhoStopped => ({
    did,
    by: byOf(command),
    at: log.toOurs(ids.boxOf(command.log), command.time),
  });
  const isRefused = (command: Command): boolean => wasRefused(log, command);
  const hasGoneOn = (command: Command): boolean =>
    isStart(command) && !isRefused(command) && !isTakenBack(log, session, command);
  const isStopped = (turn: unknown): boolean =>
    (stopping !== undefined && turn === stopping) ||
    (typeof turn === 'string' && sinceTurn.wasStopped(log, session, turn));
  const since = (turn: unknown): Iterable<Command> =>
    typeof turn === 'string' ? sinceTurn.commands(log, session, turn) : log.commandsTo(session);
  const isByManager = (turn: unknown): boolean =>
    [...since(turn)].some(
      (one) => isStop(one) && byOf(one) !== operator && turnOf(one) === turn && !isRefused(one),
    );
  // Whether the operator had it go on after this turn was stopped, and before this Stop of it.
  const isLate = (stop: Command): boolean => {
    const all = [...since(turnOf(stop))];
    const before = all.slice(all.findIndex(({ body }) => body.id === stop.body.id) + 1);
    const first = before.findIndex(
      (one) => isStop(one) && turnOf(one) === turnOf(stop) && !isRefused(one),
    );
    return before
      .slice(0, Math.max(first, 0))
      .some((one) => byOf(one) === operator && hasGoneOn(one));
  };
  const counts = (stop: Command): boolean =>
    !isRefused(stop) ||
    (byOf(stop) === operator &&
      (isStopped(turnOf(stop)) || isByManager(turnOf(stop))) &&
      !isLate(stop));
  let byManager: WhoStopped | undefined;
  for (const command of log.commandsTo(session)) {
    if (hasGoneOn(command)) return byManager ?? last('started', command);
    if (!isStop(command) || !counts(command)) continue;
    if (byOf(command) === operator) return last('stopped', command);
    byManager ??= last('stopped', command);
  }
  return byManager;
};
