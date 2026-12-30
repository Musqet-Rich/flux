import type { QueueItem } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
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
  // As in the queue.
  readonly from: string;
  readonly sentTo?: number | null | undefined;
  // As the person wrote it, with what is said of its files.
  readonly text: string;
  // Nothing of this session is in the history that the agent goes on with.
  readonly hasReadNothing: boolean;
  // What goes in front of it and is only to be known.
  readonly toKnow?: readonly Known[];
}

interface Words {
  readonly text: string;
  readonly entries: readonly Draft[];
}

const next = 'The message for you now:';

// What the agent gets for the message that starts a turn, and what has to be in the log before it does.
// In a team the first line says who speaks. Then comes what holds for the agent: once for each change,
// and again if it is not in its context any more (4-session-life, 3.8). Then the chat, if the agent knows
// nothing of it, and last the message. Orders that are only to be known stand before all that, each
// with a line of its own.
export const wordsForAgent = (
  parts: Pick<SessionParts, 'log' | 'attachments' | 'notes'>,
  session: SessionLog,
  { id, from, sentTo, text, hasReadNothing, toKnow = [] }: Next,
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
    const isForgotten = !given && hasReadNothing;
    entries.push(...(given?.entries ?? (isForgotten ? standingWords.forgotten(session, one) : [])));
  }
  const known = toKnow.map((one) =>
    whoSpeaks.withLine(whoSpeaks.lineToKnow(parts.log, session.session, one), one.text),
  );
  // Without a line of its own the message has to be told from what stands before it.
  const isBehind = inFront.length > 0 || (known.length > 0 && line === undefined);
  const all = [...inFront, ...(isBehind ? [next] : []), whole].join('\n\n');
  return { text: [...known, whoSpeaks.withLine(line, all)].join('\n\n'), entries };
};
