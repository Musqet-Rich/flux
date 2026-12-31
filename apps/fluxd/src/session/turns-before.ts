import type { Command, Report, TurnEnded } from '@flux/protocol';

import { record } from '../agent/record.ts';
import type { LogStore } from '../log/log-store.ts';
import { type TurnBack, turnsBack } from './turns-back.ts';

// Three in a row are enough.
const most = 3;

type Read = Pick<TurnEnded, 'read' | 'unsure'>;

const hasUsed = ({ usage }: TurnEnded): boolean =>
  (usage ?? []).some(({ input, output }) => (input ?? 0) > 0 || (output ?? 0) > 0);

type Row = 'some' | 'third' | 'again' | 'more';

const isFailure = (code: TurnBack['code']): boolean => code === 'failed' || code === 'failed_again';

// Without those that tell nothing of its work: that Flux
// opened only to close a message, or in which the program answered an order by itself.
const isOfItsWork = ({ turn, code }: TurnBack): boolean => {
  if (turn.how !== 'finished') return true;
  return code === undefined ? hasUsed(turn) : code === null || code === 'no_report';
};

const ofItsWork = (before: Iterable<TurnBack>): Iterable<TurnBack> => ({
  *[Symbol.iterator]() {
    for (const one of before) if (isOfItsWork(one)) yield one;
  },
});

const isOrder = ({ name, args }: Pick<Command, 'name' | 'args'>): boolean =>
  name === 'session.send' && record(args)['onlyToKnow'] !== true;

// Whether it had anything to do from a person or from another session, and not only from Flux.
const isOrdered = (log: LogStore, { read, unsure }: Read): boolean =>
  [...read, ...(unsure ?? [])].some((id) => {
    const command = log.command(id)?.body;
    return command !== undefined && isOrder(command);
  });

// What lets go of all that is held.
const goesOn = new Set(['session.continue', 'queue.now']);

// Whether somebody sent it something since its last failure that was told, or pressed "Go on" or "Send now". No
// turn names that command, as what its agent reads then is written by Flux, nor an order that failed before it was
// read. One that was taken back is nobody's to hear of.
const isAskedAnew = (log: LogStore, session: string): boolean => {
  const told = log
    .values('report', session)
    .filter(({ body }) => isFailure(body.code))
    .reduce((last, { stamp }) => Math.max(last, stamp), 0);
  for (const { stamp, body } of log.commandsTo(session)) {
    if (stamp <= told) return false;
    if (log.results(body.id).some((one) => one.body.state === 'refused')) continue;
    // Its end was told, and with that what was sent before is over.
    if (body.name === 'session.stop') return false;
    if (log.queueItem(session, body.id)?.body.status === 'removed') continue;
    if (goesOn.has(body.name) || isOrder(body)) return true;
  }
  return false;
};

// Why the turns failed since one finished, the last one first. One that was lost to an account, was
// stopped or was cut neither counts nor ends the row, and nor does one that had done its work when it
// failed.
const reasonsIn = (before: Iterable<TurnBack>): (string | null)[] => {
  const reasons = [];
  for (const { turn, code } of before) {
    if (turn.how === 'finished') break;
    if (turn.how === 'failed' && code !== 'no_report') reasons.push(turn.reason ?? null);
  }
  return reasons;
};

// Whether a turn that fails for this reason now is the third in a row, or one more after such a third.
const inRow = (before: Iterable<TurnBack>, reason: string | null): Exclude<Row, 'again'> => {
  const reasons = [reason, ...reasonsIn(before)];
  const isThird = (at: number): boolean =>
    reasons.length >= at + most && reasons.slice(at, at + most).every((one) => one === reason);
  if (reasons.some((_, at) => at > 0 && isThird(at))) return 'more';
  return isThird(0) ? 'third' : 'some';
};

// What was sent to it after the third fails unheard, unless that is told as well.
const rowOf = (
  log: LogStore,
  session: string,
  { reason, ...last }: Read & Pick<TurnEnded, 'reason'>,
  before: Iterable<TurnBack>,
): Row => {
  const row = inRow(ofItsWork(before), reason ?? null);
  if (row !== 'more') return row;
  if (isOrdered(log, last)) return 'again';
  for (const { turn, code } of before) {
    if (isFailure(code)) break;
    if (isOrdered(log, turn)) return 'again';
  }
  return isAskedAnew(log, session) ? 'again' : 'more';
};

const failed = (log: LogStore, session: string, last: Read & Pick<TurnEnded, 'reason'>): Row =>
  rowOf(log, session, last, turnsBack(log, session));

// Those after this one, which stands among them.
const olderThan = (all: Iterable<TurnBack>, last: TurnEnded): Iterable<TurnBack> => ({
  *[Symbol.iterator]() {
    let isPast = false;
    for (const one of all) {
      if (isPast) yield one;
      isPast ||= one.turn === last;
    }
  },
});

// The same of the last turn, if that failed and nobody was told, as the agent was to go on with a message
// by itself.
const untold = (log: LogStore, session: string): Row | undefined => {
  const turns = turnsBack(log, session);
  for (const one of turns) {
    if (isOfItsWork(one)) {
      const isUntold = one.turn.how === 'failed' && one.code === undefined;
      return isUntold ? rowOf(log, session, one.turn, olderThan(turns, one.turn)) : undefined;
    }
    // A turn that only closed what it left has said so.
    if (isFailure(one.code)) return undefined;
  }
  return undefined;
};

// Whether the last turn was lost to the service as well. A cut one says nothing of that.
const wasOut = (log: LogStore, session: string): boolean => {
  for (const { turn } of ofItsWork(turnsBack(log, session)))
    if (turn.how !== 'cut') return turn.how === 'out' && turn.reason === 'service';
  return false;
};

// Whether its last turns failed for the same reason, so many in a row that the next one would as well.
const keepsFailing = (log: LogStore, session: string): boolean => {
  const last = reasonsIn(ofItsWork(turnsBack(log, session))).slice(0, most);
  return last.length === most && last.every((one) => one === last[0]);
};

// Of these turns and reports, the last ones of a session, the report on the last turn that was of its
// work. Both the newest first.
const reported = (turns: readonly TurnEnded[], reports: readonly Report[]): Report | undefined => {
  const of = (turn: TurnEnded): Report | undefined =>
    reports.find((report) => report.turn === turn.turn);
  const work = turns.find((turn) => {
    const report = of(turn);
    return isOfItsWork({ turn, code: report && (report.code ?? null) });
  });
  return work && of(work);
};

export const turnsBefore = { failed, untold, wasOut, keepsFailing, reported };
