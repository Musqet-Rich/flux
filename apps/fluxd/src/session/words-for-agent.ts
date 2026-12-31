import type { QueueItem } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import { reportsWaiting } from '../team/reports-waiting.ts';
import { chatInFront } from './chat-in-front.ts';
import { notesInFront } from './notes-in-front.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { standingWords } from './standing-words.ts';
import { whatHolds } from './what-holds.ts';
import { whoSpeaks } from './who-speaks.ts';

interface Known extends Pick<QueueItem, 'id' | 'from' | 'sentTo'> {
  readonly text: string;
}

interface Next {
  readonly id: string;
  // As in the queue.
  readonly from: string;
  readonly sentTo?: number | null | undefined;
  // As the person wrote it, with what is said of its files.
  readonly text: string;
  // Nothing of this session is in the history that the agent goes on with.
  readonly hasReadNothing: boolean;
  // What goes in front of it and is only to be known.
  readonly toKnow?: readonly Known[];
  // What Flux says in front of an order: the reports that go along with it.
  readonly beside?: string | undefined;
}

interface Words {
  readonly text: string;
  readonly entries: readonly Draft[];
}

const next = 'The message for you now:';

const bringsReports = ({ mode, reports }: QueueItem): boolean =>
  mode === 'steer' && (reports ?? []).length > 0;

// The operator's words and reports never share a turn, so a manager only hears that some wait (6-director,
// 3.3). They still do after that. Nothing in a turn that brings it reports anyway.
const reportsWait = ({ log }: Pick<SessionParts, 'log'>, session: SessionLog): string[] => {
  // A steer that waits goes into this turn as well.
  if (session.waiting().some((one) => bringsReports(one))) return [];
  const { count } = reportsWaiting(log, session.session);
  if (count === 0) return [];
  return [
    `${count === 1 ? '1 report waits' : `${String(count)} reports wait`}, see \`flux_read\`.`,
  ];
};

// What the agent gets for the message that starts a turn, and what has to be in the log before it does.
// In a team the first line says who speaks. Then comes what holds for the agent: once for each change,
// and again if it is not in its context any more (4-session-life, 3.8). Then the chat, if the agent knows
// nothing of it, and last the message. Orders that are only to be known stand before all that, each
// with a line of its own, and then the reports that an order takes along.
export const wordsForAgent = (
  parts: Pick<SessionParts, 'log' | 'attachments' | 'notes'>,
  session: SessionLog,
  { id, from, sentTo, text, hasReadNothing, toKnow = [], beside: along }: Next,
): Words => {
  const nameOf = (sender: string): string | undefined =>
    whoSpeaks.nameOf(parts.log, session.session, { from: sender });
  const beside = toKnow.map((one) => one.id);
  const whole = hasReadNothing ? chatInFront(parts, session, { id, text, beside }, nameOf) : text;
  const line = whoSpeaks.lineFor(parts.log, session.session, { from, sentTo, text: whole });
  const isAlone = line === undefined && whoSpeaks.isCommand(whole);
  const inFront: string[] = [];
  const entries: Draft[] = [];
  for (const one of whatHolds(parts, session)) {
    const how = { message: id, hasReadNothing };
    const given = isAlone ? undefined : standingWords.withMessage(session, one, how);
    if (given) inFront.push(given.words);
    // Below the card, if the agent knows nothing of its role any more.
    if (given?.isAnew === true) inFront.push(...notesInFront(parts, session, one.role));
    const isForgotten = !given && hasReadNothing;
    entries.push(...(given?.entries ?? (isForgotten ? standingWords.forgotten(session, one) : [])));
  }
  if (from === 'operator' && !isAlone && !whoSpeaks.isCommand(text)) {
    inFront.push(...reportsWait(parts, session));
  }
  const known = [
    ...toKnow.map((one) =>
      whoSpeaks.withLine(whoSpeaks.lineToKnow(parts.log, session.session, one), one.text),
    ),
    ...(along === undefined ? [] : [whoSpeaks.withLine('[From Flux]', along)]),
  ];
  // Without a line of its own the message has to be told from what stands before it.
  const isBehind = inFront.length > 0 || (known.length > 0 && line === undefined);
  const all = [...inFront, ...(isBehind ? [next] : []), whole].join('\n\n');
  return { text: [...known, whoSpeaks.withLine(line, all)].join('\n\n'), entries };
};
