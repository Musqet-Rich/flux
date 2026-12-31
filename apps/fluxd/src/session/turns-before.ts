import type { Report, TurnEnded } from '@flux/protocol';

import { record } from '../agent/record.ts';
import type { LogStore } from '../log/log-store.ts';

// Three in a row are enough.
const most = 3;

type Read = Pick<TurnEnded, 'read' | 'unsure'>;

interface Before {
  readonly turn: TurnEnded;
  // Of its report: nothing if there is none, and `null` if it is the agent's.
  readonly code: string | null | undefined;
}

const hasUsed = ({ usage }: TurnEnded): boolean =>
  (usage ?? []).some(({ input, output }) => (input ?? 0) > 0 || (output ?? 0) > 0);

type Row = 'some' | 'third' | 'again' | 'more';

const isFailure = (code: Before['code']): boolean => code === 'failed' || code === 'failed_again';

const all = (log: LogStore, session: string): Before[] => {
  const codes = new Map(
    log.values('report', session).map(({ body }) => [body.turn, body.code ?? null]),
  );
  return log
    .turns(session)
    .map(({ body }) => ({ turn: body, code: codes.get(body.turn) }))
    .toReversed();
};

// Without those that tell nothing of its work: that Flux
// opened only to close a message, or in which the program answered an order by itself.
const isOfItsWork = ({ turn, code }: Before): boolean => {
  if (turn.how !== 'finished') return true;
  return code === undefined ? hasUsed(turn) : code === null || code === 'no_report';
};

const ofItsWork = (log: LogStore, session: string): Before[] =>
  all(log, session).filter((one) => isOfItsWork(one));

// Whether it had anything to do from a person or from another session, and not only from Flux.
const isOrdered = (log: LogStore, { read, unsure }: Read): boolean =>
  [...read, ...(unsure ?? [])].some((id) => {
    const { name = '', args } = log.command(id)?.body ?? {};
    return name === 'session.send' && record(args)['onlyToKnow'] !== true;
  });

// Whether somebody pressed "Go on" since its last failure that was told. No turn names that command, as what
// its agent reads then is written by Flux.
const isLetGoOn = (log: LogStore, session: string): boolean => {
  const told = log
    .values('report', session)
    .filter(({ body }) => isFailure(body.code))
    .reduce((last, { stamp }) => Math.max(last, stamp), 0);
  for (const { stamp, body } of log.commandsTo(session)) {
    if (stamp <= told) return false;
    if (body.name !== 'session.continue') continue;
    if (!log.results(body.id).some((one) => one.body.state === 'refused')) return true;
  }
  return false;
};

// Why the turns failed since one finished, the last one first. One that was lost to an account, was
// stopped or was cut neither counts nor ends the row, and nor does one that had done its work when it
// failed.
const reasonsIn = (before: readonly Before[]): (string | null)[] => {
  const reasons = [];
  for (const { turn, code } of before) {
    if (turn.how === 'finished') break;
    if (turn.how === 'failed' && code !== 'no_report') reasons.push(turn.reason ?? null);
  }
  return reasons;
};

// Whether a turn that fails for this reason now is the third in a row, or one more after such a third.
const inRow = (before: readonly Before[], reason: string | null): Exclude<Row, 'again'> => {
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
  before: Before[],
): Row => {
  const row = inRow(
    before.filter((one) => isOfItsWork(one)),
    reason ?? null,
  );
  if (row !== 'more') return row;
  const toldAt = before.findIndex(({ code }) => isFailure(code));
  const since = [
    last,
    ...before.slice(0, toldAt === -1 ? undefined : toldAt).map(({ turn }) => turn),
  ];
  return since.some((one) => isOrdered(log, one)) || isLetGoOn(log, session) ? 'again' : 'more';
};

const failed = (log: LogStore, session: string, last: Read & Pick<TurnEnded, 'reason'>): Row =>
  rowOf(log, session, last, all(log, session));

// The same of the last turn, if that failed and nobody was told, as the agent was to go on with a message
// by itself.
const untold = (log: LogStore, session: string): Row | undefined => {
  const turns = all(log, session);
  const at = turns.findIndex((one) => isOfItsWork(one));
  const last = turns[at];
  if (last?.turn.how !== 'failed') return undefined;
  // Also if a turn that only closed what it left has said so.
  if (last.code !== undefined || turns.slice(0, at).some(({ code }) => isFailure(code)))
    return undefined;
  return rowOf(log, session, last.turn, turns.slice(at + 1));
};

// Whether the last turn was lost to the service as well. A cut one says nothing of that.
const wasOut = (log: LogStore, session: string): boolean => {
  const last = ofItsWork(log, session).find(({ turn }) => turn.how !== 'cut')?.turn;
  return last?.how === 'out' && last.reason === 'service';
};

// Whether its last turns failed for the same reason, so many in a row that the next one would as well.
const keepsFailing = (log: LogStore, session: string): boolean => {
  const last = reasonsIn(ofItsWork(log, session)).slice(0, most);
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
