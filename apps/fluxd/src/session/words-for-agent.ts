import type { QueueItem } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import { type Handover, handover } from '../team/handover.ts';
import { reportsWaiting } from '../team/reports-waiting.ts';
import { chatInFront } from './chat-in-front.ts';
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
  // Those that its item names, as a wake or an order brings them.
  readonly reports?: QueueItem['reports'];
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
  // It is a wake, which brings reports itself.
  readonly isWake?: boolean;
  // What it was given with this message already, by an agent that did not take it.
  readonly handover?: Handover | undefined;
}

interface Words {
  readonly text: string;
  // What of it is to be named by the item of this message.
  readonly handover?: Handover | undefined;
  readonly entries: readonly Draft[];
}

const next = 'The message for you now:';

const fromFlux = (text: string): string => whoSpeaks.withLine('[From Flux]', text);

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

// In front of all else in a message with a handover, as that is long.
const comesFirst = (from: string): string[] =>
  from === 'operator'
    ? [
        'The operator wrote to you. Their words stand at the very end of this message, below the line [From the operator], and they come first. All before that line is for you to know.',
      ]
    : [];

interface Standing {
  readonly inFront: readonly string[];
  readonly entries: readonly Draft[];
  // The agent knows nothing of its role yet, or nothing any more.
  readonly isAnew: boolean;
}

// What holds for the agent and that it does not know. `isAlone`: nothing may stand with the message.
const standingFor = (
  parts: Pick<SessionParts, 'log' | 'notes'>,
  session: SessionLog,
  { id, hasReadNothing }: Pick<Next, 'id' | 'hasReadNothing'>,
  isAlone: boolean,
): Standing => {
  const all = whatHolds(parts, session).map((one) => {
    const how = { message: id, hasReadNothing };
    const given = isAlone ? undefined : standingWords.withMessage(session, one, how);
    const isForgotten = !given && hasReadNothing;
    const entries = isForgotten ? standingWords.forgotten(session, one) : [];
    return { name: one.name, given, entries };
  });
  return {
    inFront: all.flatMap(({ given }) => (given ? [given.words] : [])),
    entries: all.flatMap(({ given, entries }) => given?.entries ?? entries),
    isAnew: all.some(({ name, given }) => name === 'card' && given?.isAnew === true),
  };
};

const handoverFor = (
  { log, notes, box }: Pick<SessionParts, 'log' | 'notes' | 'box'>,
  session: SessionLog,
  { text, isWake = false, beside, reports, handover: before }: Next,
  isAnew: boolean,
): Handover | undefined =>
  before ??
  handover({
    log,
    notes,
    box,
    now: session.now(),
    session: session.session,
    isAnew,
    hasBegun:
      standingWords.lastOf(session, 'card') !== null || (session.state()?.history ?? null) !== null,
    beside: isWake ? text : beside,
    brought: (reports ?? []).map(({ id }) => id),
  });

// What the agent gets for the message that starts a turn, and what has to be in the log before it does.
// In a team the first line says who speaks. Then comes what holds for the agent: once for each change,
// and again if it is not in its context any more (4-session-life, 3.8). Then the chat, if the agent knows
// nothing of it, and last the message. Orders that are only to be known stand before all that, each
// with a line of its own, and then the reports that an order takes along. A manager that begins anew gets
// what it has to know of its team before that line, with its card.
export const wordsForAgent = (
  parts: Pick<SessionParts, 'log' | 'attachments' | 'notes' | 'box'>,
  session: SessionLog,
  message: Next,
): Words => {
  const { id, from, sentTo, text, hasReadNothing, toKnow = [], beside: along } = message;
  const nameOf = (sender: string): string | undefined =>
    whoSpeaks.nameOf(parts.log, session.session, { from: sender });
  const beside = toKnow.map((one) => one.id);
  const whole = hasReadNothing ? chatInFront(parts, session, { id, text, beside }, nameOf) : text;
  const line = whoSpeaks.lineFor(parts.log, session.session, { from, sentTo, text: whole });
  const isAlone = line === undefined && whoSpeaks.isCommand(whole);
  const { inFront, entries, isAnew } = standingFor(parts, session, message, isAlone);
  const hands = isAlone ? undefined : handoverFor(parts, session, message, isAnew);
  const waits =
    from === 'operator' && !isAlone && !hands && !whoSpeaks.isCommand(text)
      ? reportsWait(parts, session)
      : [];
  const known = [
    ...(hands ? [fromFlux([...comesFirst(from), ...inFront, hands.text].join('\n\n'))] : []),
    ...toKnow.map((one) =>
      whoSpeaks.withLine(whoSpeaks.lineToKnow(parts.log, session.session, one), one.text),
    ),
    ...(along === undefined ? [] : [fromFlux(along)]),
  ];
  const above = [...(hands ? [] : inFront), ...waits];
  // Without a line of its own the message has to be told from what stands before it.
  const isBehind = above.length > 0 || (known.length > 0 && line === undefined);
  const all = [...above, ...(isBehind ? [next] : []), whole].join('\n\n');
  return { text: [...known, whoSpeaks.withLine(line, all)].join('\n\n'), entries, handover: hands };
};
