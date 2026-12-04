import type { KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { clipLine } from './clip-line.ts';
import type { AskRegistry, OpenAsk } from './create-ask-registry.ts';
import type { EventLog } from './create-event-log.ts';
import type { SessionRecord } from './create-session-store.ts';
import { DaemonError } from './daemon-error.ts';

// The manager tools' side of `flux_ask` (ADR 0042 § 9, build step 1): `flux_session_answer`
// answers a session's open ask through the registry, a send to a session with an open ask is
// refused, and the list and read show each session's open asks. A plain 0025 manager may answer
// only the sessions it opened (the session's persisted `opener`); a send is refused whoever the
// manager is, because it would queue behind the ask and reach the agent stale.

export interface AnswerRequest {
  session: string;
  askId: string;
  answer: string;
}

// `scoped`: the caller is a `chain` manager whose reach covers the target (ADR 0042 § 2,
// manager/chain-scope.ts), which replaces "only the sessions it opened".
const mayAnswer = (caller: string, target: SessionRecord, scoped: boolean): boolean =>
  scoped || target.opener === caller;

const whyMay = (caller: string, target: SessionRecord): string =>
  target.opener === caller ? 'You opened it' : 'It is in your reach';

type Answered = Extract<KnownEvent, { type: 'ask.answered' }>;
const describe = (event: Answered): string => {
  const { by, manager } = event.payload;
  if (manager !== undefined) return `answered by manager ${manager}`;
  if (by === 'device') return 'answered by the operator';
  return by === 'timeout' ? 'settled by its timeout' : 'aborted';
};

// How an ask of this session that is no longer pending was settled, read from its log; null if
// the session never asked it. Only reached on a miss, so the full read is rare.
const settledHow = (log: EventLog, session: string, askId: string): string | null => {
  let asked = false;
  let how = 'settled';
  let since = 0;
  for (;;) {
    const page = log.read(session, since);
    for (const event of page.events) {
      if (!fluxEvent.isKnown(event)) continue;
      if (event.type === 'ask' && event.payload.askId === askId) asked = true;
      if (event.type === 'ask.answered' && event.payload.askId === askId) how = describe(event);
    }
    const last = page.events.at(-1);
    if (page.complete || last === undefined) return asked ? how : null;
    since = last.seq;
  }
};

// The first answer wins (the registry settles an ask once); a late call gets `already_answered`.
const answer = (
  asks: AskRegistry,
  log: EventLog,
  request: AnswerRequest,
  target: SessionRecord,
  scoped = false,
): { answered: string } => {
  const { askId } = request;
  if (target.archived) throw new DaemonError('bad_params', `session ${target.session} is archived`);
  if (!mayAnswer(request.session, target, scoped)) {
    throw new DaemonError(
      'bad_params',
      `you did not open session ${target.session}, so you may not answer its asks: tell the operator it is waiting on ask ${askId}`,
    );
  }
  const open = asks.lookup(askId);
  if (open !== undefined && open.session !== target.session) {
    throw new DaemonError('not_found', `ask ${askId} is not on session ${target.session}`);
  }
  if (open !== undefined) {
    asks.answer(askId, request.answer, request.session);
    return { answered: askId };
  }
  const how = settledHow(log, target.session, askId);
  if (how === null)
    throw new DaemonError('not_found', `no ask ${askId} on session ${target.session}`);
  throw new DaemonError('conflict', `already_answered: ask ${askId} was already ${how}`);
};

// Refused while the target has an open ask, for every manager. The error names the ask and says
// what to do instead, so a plain manager is never left stuck.
const refuseSend = (
  asks: AskRegistry,
  caller: string,
  target: SessionRecord,
  scoped = false,
): void => {
  const waiting = asks.openFor(target.session)[0];
  if (waiting === undefined) return;
  const next = mayAnswer(caller, target, scoped)
    ? `${whyMay(caller, target)}, so answer it with flux_session_answer (target ${target.session}, askId ${waiting.askId}).`
    : 'You did not open it, so you may not answer it: tell the operator it is waiting.';
  throw new DaemonError(
    'conflict',
    `session ${target.session} is waiting on an answer to ask ${waiting.askId} ("${clipLine(waiting.question)}"), so a send would queue behind it and reach the agent stale. ${next}`,
  );
};

// The open asks as the list carries them: id, question and any options.
const listed = (asks: AskRegistry, session: string): Omit<OpenAsk, 'session'>[] =>
  asks
    .openFor(session)
    .map(({ askId, question, options }) =>
      options === undefined ? { askId, question } : { askId, question, options },
    );

// The read digest's section on open asks, each question in full; empty when there are none.
const readSection = (
  asks: AskRegistry,
  caller: string,
  target: SessionRecord,
  scoped = false,
): string => {
  const open = asks.openFor(target.session);
  if (open.length === 0) return '';
  const how = mayAnswer(caller, target, scoped)
    ? `${target.opener === caller ? 'you opened this session' : 'this session is in your reach'}, so answer with flux_session_answer`
    : 'you did not open this session, so tell the operator';
  const lines = open.map(
    (o) =>
      `ask ${o.askId}: ${o.question}${o.options === undefined ? '' : `\noptions: ${o.options.join(' | ')}`}`,
  );
  return `\n\nwaiting on ${open.length === 1 ? 'an answer' : 'answers'} (${how}):\n${lines.join('\n')}`;
};

// The read digest's line for a settled ask: how it was settled, then the answer when there was one.
const answeredLine = (event: Answered): string => {
  const { answer: text } = event.payload;
  return `ask ${describe(event)}${text === '' ? '' : `: ${clipLine(text)}`}`;
};

// One value export per file (engineering.md § Code style).
export const managerAsks: {
  answer: typeof answer;
  refuseSend: typeof refuseSend;
  listed: typeof listed;
  readSection: typeof readSection;
  answeredLine: typeof answeredLine;
} = { answer, refuseSend, listed, readSection, answeredLine };
