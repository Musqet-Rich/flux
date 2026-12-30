import type { Report, ReportCode } from '@flux/protocol';

import type { TurnEnd } from '../agent/agent.ts';
import { isQuestion } from './is-question.ts';

// What an agent, or Flux in its place, says of a turn. It gets its id when the turn ends.
export type SaidOfTurn = Omit<Report, 'id' | 'turn'>;

interface Told {
  // The last piece of text that the agent wrote in it.
  readonly said: string;
  // The same when it was asked for a report. Nothing if it was not.
  readonly saidWhenAsked: string | undefined;
  // What the agent reported of it, the last time.
  readonly report: SaidOfTurn | undefined;
  readonly hasCompacted: boolean;
}

export interface AtEnd {
  readonly how: TurnEnd['how'];
  // Whether the session reports to anybody.
  readonly isManaged: boolean;
  // Somebody is stopping it, or Flux is.
  readonly isStopping: boolean;
  // The agent still holds a message that it has not read, and goes on with that by itself.
  readonly goesOn: boolean;
  // The program answered an order by itself, and the agent did nothing.
  readonly isOwnOrder: boolean;
}

// Of a whole report, in UTF-16 units, as `length` counts (6-director, 2).
const most = 4000;

// A hook of the person can ask for work in the same moment, and the agent reads both together.
const onlyThat =
  'Flux wants nothing else: do no more work because of this, and do not repeat your last reply. If another hook asks for something, do that first.';
const question = `This is from Flux. This turn has no report yet. Call \`flux_report\` now, once, with what came of the turn. ${onlyThat}`;
const questionAgain = `This is from Flux. You read a message after your report of this turn. Call \`flux_report\` once more, with what came of the whole turn: it takes the place of the first. ${onlyThat}`;

const saidNothing = 'The turn ended without a report, and the agent wrote no reply in it.';

// The beginning of a reply that is longer than a report may be, and that it was cut.
const shortened = (reply: string): string => {
  if (reply.length <= most) return reply;
  const note = `\n\n[Flux cut this here. The whole reply has ${String(reply.length)} characters.]`;
  // Not in the middle of a character.
  return `${reply.slice(0, most - note.length).replace(/[\uD800-\uDBFF]$/u, '')}${note}`;
};

// Before the question, as what the agent says after that is about the question.
const lastReply = ({ said, saidWhenAsked }: Told): string => saidWhenAsked ?? said;

const inPlace = (turn: Told): SaidOfTurn => {
  const reply = lastReply(turn).trim();
  return {
    kind: 'stopped',
    needs: isQuestion(reply) ? 'manager' : 'none',
    code: 'no_report' satisfies ReportCode,
    status: reply === '' ? saidNothing : shortened(reply),
  };
};

// An order such as `/compact`.
const compacted: SaidOfTurn = {
  kind: 'progress',
  needs: 'none',
  code: 'compacted' satisfies ReportCode,
  status: 'Its context was compacted, and nothing else was done.',
};

// The report that is written with the end of a turn, if one is. That of a turn that was stopped or lost
// is not kept: its work was not done. A turn that failed with the question had done its work, and
// `no_report` beside `failed` is how the log shows that.
const atEnd = (
  turn: Told,
  { how, isManaged, isStopping, goesOn, isOwnOrder }: AtEnd,
): SaidOfTurn | undefined => {
  if (!isManaged) return undefined;
  if (how === 'finished' && turn.report) return turn.report;
  if (isStopping || goesOn) return undefined;
  // Of an order such as `/cost` there is nothing to report.
  if (isOwnOrder && how === 'finished') return turn.hasCompacted ? compacted : undefined;
  const isOver = how === 'finished' || (how === 'failed' && turn.saidWhenAsked !== undefined);
  return isOver ? inPlace(turn) : undefined;
};

// Whether somebody has to do something before the session can go on (4-session-life, 2.2). A report of
// the agent alone decides that. Without one its last reply does, if that ends in a question.
const asks = (turn: Told, report?: SaidOfTurn): boolean => {
  if (!report || typeof report.code === 'string') return isQuestion(lastReply(turn));
  return ['question', 'blocked'].includes(report.kind) || report.needs === 'operator';
};

export const turnReport = { most, question, questionAgain, atEnd, asks };
