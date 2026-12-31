import { commands, fluxItem } from '@flux/protocol';
import { createHash } from 'node:crypto';

import { list } from '../agent/list.ts';
import { record } from '../agent/record.ts';
import type { Draft, LogStore } from '../log/log-store.ts';
import { team } from '../team/team.ts';
import { whoStopped } from '../team/who-stopped.ts';
import { type Halt, ownReport, type Stopper } from './own-report.ts';
import { type Held, ownReportWords } from './own-report-words.ts';
import { turnsBefore } from './turns-before.ts';

type Fields = Readonly<Record<string, unknown>>;

const bodiesOf = (drafts: readonly Draft[], kind: Draft['kind']): Fields[] =>
  drafts.filter((one) => one.kind === kind).map(({ body }) => record(body));

const isText = (value: unknown): value is string => typeof value === 'string';

// The turn that a Stop of this session named, by the id of that command.
const turnOfStop = (log: LogStore, session: string, id: unknown): string | undefined => {
  const { to, name = '', args } = (isText(id) ? log.command(id)?.body : undefined) ?? {};
  const isIt = to === session && name === 'session.stop' && commands.understands(name, args);
  return isIt ? args.turn : undefined;
};

// The turn that somebody's Stop has ended with these. Flux stops some by itself, as one that the agent
// opened after a Stop: nobody is told of that.
const stoppedTurn = (
  log: LogStore,
  session: string,
  drafts: readonly Draft[],
  ended: Fields | undefined,
): string | undefined => {
  const done = bodiesOf(drafts, 'command.result')
    .filter(({ state }) => state === 'done')
    .map(({ id }) => turnOfStop(log, session, id))
    .find((turn) => turn !== undefined);
  // The command has its result already if fluxd went down after the Stop had begun.
  const { how, turn } = ended ?? {};
  if (done !== undefined || how !== 'stopped' || !isText(turn)) return done;
  // The newest first, and no more of them are read than up to that one.
  for (const { body } of log.commandsTo(session)) {
    if (turnOfStop(log, session, body.id) === turn) return turn;
  }
  return undefined;
};

const stopper = (log: LogStore, session: string, turn: string): Stopper | undefined => {
  const by = whoStopped(log, session, turn);
  if (by?.did !== 'stopped') return undefined;
  if (by.by === 'operator') return 'operator';
  const row = team.row(log, session);
  const isAbove = row && team.roleOf(log, row) === 'builder' && by.by !== row.reportsTo;
  return isAbove === true ? 'director' : 'manager';
};

// Not what is only to be known: nothing waits for that, and nothing goes on with it (6-director, 3.2).
const itemsIn = (drafts: readonly Draft[]): Fields[] =>
  bodiesOf(drafts, 'queue').filter(({ onlyToKnow }) => onlyToKnow !== true);

// The queue as it is once these are written.
const queueAfter = (log: LogStore, session: string, drafts: readonly Draft[]): Fields[] => {
  const items = new Map<unknown, Fields>(
    log.queue(session).map(({ body }) => [body.id, record(body)]),
  );
  for (const item of itemsIn(drafts)) items.set(item['id'], { ...items.get(item['id']), ...item });
  return [...items.values()];
};

// What waited after a failed turn was taken out, so nothing goes on any more.
const isEmptied = (log: LogStore, session: string, drafts: readonly Draft[]): boolean =>
  itemsIn(drafts).some(({ status }) => status === 'removed') &&
  !queueAfter(log, session, drafts).some(({ status }) => status === 'waiting');

// Something goes next, and that is not the work that the session was at.
const isLeft = (queue: readonly Fields[]): boolean => {
  const waiting = queue.filter(({ status }) => status === 'waiting');
  const isOfItsWork = ({ from, what }: Fields): boolean =>
    fluxItem.isOfItsWork({ from: isText(from) ? from : '', what: isText(what) ? what : null });
  return waiting.length > 0 && !waiting.some((one) => isOfItsWork(one));
};

const heldIn = (queue: readonly Fields[]): Held[] =>
  queue
    .filter((one) => one['status'] === 'held' && fluxItem.isWritten(one))
    .map(({ from, message }) => {
      const { text, attachments } = record(message);
      return {
        isOperators: from === 'operator',
        text: isText(text) ? text : '',
        files: list(attachments).length,
      };
    });

const factsOf = (
  log: LogStore,
  session: string,
  drafts: readonly Draft[],
  goesOn: boolean,
): Halt => {
  const { run, why } = log.values('session.state', session)[0]?.body ?? {};
  const before = { run, why };
  const [ended] = bodiesOf(drafts, 'turn.ended');
  const changes = [before, ...bodiesOf(drafts, 'session.state')];
  const after: Fields = Object.fromEntries(changes.flatMap((one) => Object.entries(one)));
  const stopped = stoppedTurn(log, session, drafts, ended);
  const { how: ownHow, reason, read, unsure } = ended ?? {};
  const how = ownHow ?? (isEmptied(log, session, drafts) ? 'finished' : undefined);
  return {
    before,
    after,
    ended: how,
    goesOn,
    isStopped: stopped !== undefined,
    stoppedBy: stopped === undefined ? undefined : stopper(log, session, stopped),
    // Read from the whole log, so only if it matters.
    ...(how === 'finished' &&
      after['why'] === 'failed' && { failed: turnsBefore.untold(log, session) }),
    ...(how === 'failed' && {
      failed: turnsBefore.failed(log, session, {
        reason: isText(reason) ? reason : null,
        read: list(read).filter((id) => isText(id)),
        unsure: list(unsure).filter((id) => isText(id)),
      }),
    }),
    ...(how === 'out' && { isStillOut: turnsBefore.wasOut(log, session) }),
  };
};

// The turn that it is about, if any: the one that ends, or the last one if what waited after it is gone.
const turnOf = (log: LogStore, session: string, drafts: readonly Draft[]): string | null => {
  const [ended] = bodiesOf(drafts, 'turn.ended');
  if (isText(ended?.['turn'])) return ended['turn'];
  if (!isEmptied(log, session, drafts)) return null;
  return log.values('session.state', session)[0]?.body.turn?.id ?? null;
};

// Always the same for the same halt, so that one that has to be written again is no second one. A halt
// without a turn goes by how many reports there are.
const idOf = (log: LogStore, session: string, turn: string | null, code: string): string => {
  const at = turn ?? String(log.values('report', session).length);
  return createHash('sha256').update([session, at, code].join('\n')).digest('base64url');
};

const isTold = (log: LogStore, session: string): boolean => {
  const row = team.row(log, session);
  return (
    row !== undefined && team.isOpen(row) && ['lead', 'builder'].includes(team.roleOf(log, row))
  );
};

const mayHalt = ({ kind, body }: Draft): boolean =>
  kind === 'session.state' ||
  kind === 'turn.ended' ||
  (kind === 'queue' && record(body)['status'] === 'removed');

// What Flux itself reports with these entries, if a session that reports to somebody comes to a halt with
// them and nothing among them says so already. `goesOn`: something of it goes on by itself.
export const haltReport = (
  log: LogStore,
  drafts: readonly Draft[],
  goesOn: boolean,
): Draft | undefined => {
  const of = drafts.find((one) => mayHalt(one));
  const session = of?.session;
  if (session === undefined || drafts.some(({ kind }) => kind === 'report')) return undefined;
  if (!isTold(log, session)) return undefined;
  const halt = factsOf(log, session, drafts, goesOn);
  const report = ownReport(halt);
  if (!report) return undefined;
  const { stoppedBy } = halt;
  const queue = queueAfter(log, session, drafts);
  const held = heldIn(queue);
  const turn = turnOf(log, session, drafts);
  return {
    kind: 'report',
    session,
    ...(of?.term !== undefined && { term: of.term }),
    body: {
      ...ownReportWords(report, { stoppedBy, goesOn, isLeft: isLeft(queue), held }),
      id: idOf(log, session, turn, report.code),
      turn,
    },
  };
};
