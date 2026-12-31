import type { InstructionsGiven, SessionState } from '@flux/protocol';
import { createHash } from 'node:crypto';

import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from './session-log.ts';

type Name = 'card' | 'instructions';

// Something that holds for an agent until it is told otherwise.
export interface Standing {
  // Where the state of the session says what the agent was given of it.
  readonly name: Name;
  // What it is to go by. `null` is nothing.
  readonly text: string | null;
  // How the agent is told that, or that nothing holds any more.
  readonly words: string;
  // How the chat is. `null` if it is not worth a word.
  readonly note: string | null;
  // Of a card: the role it is for.
  readonly role?: string;
  // What it is told as well if its context was compacted.
  readonly onceCompacted?: string;
}

type Place = Pick<InstructionsGiven, 'message' | 'turn'>;

// They were in a context that was compacted, or went with a message that may not have been read, so
// nobody knows how much of them the agent has.
const inPart = 'old';

// Tells one text from another. The text itself is not in every session.
const markOf = (text: string | null): string | null =>
  text === null ? null : createHash('sha256').update(text).digest('base64url');

const lastOf = (session: SessionLog, name: Name): InstructionsGiven | null =>
  session.state()?.[name] ?? null;

const changeTo = (
  { name, role }: Pick<Standing, 'name' | 'role'>,
  given: InstructionsGiven | null,
): Partial<SessionState> => ({ [name]: given && role !== undefined ? { ...given, role } : given });

// Whether they went to the agent for good. If their message was not read, it is back in the queue, and
// the next one starts another turn.
const wasRead = (session: SessionLog, { message, turn }: Place): boolean =>
  turn !== session.state()?.turn?.id &&
  session.given().some((item) => item.id === message && item.turn === turn);

const wasCompacted = (session: SessionLog, last: InstructionsGiven | null): boolean =>
  (session.state()?.contextCompacted ?? null) !== (last?.compacted ?? null);

// The mark of what the agent goes by, or null if it has none.
const knownTo = (session: SessionLog, last: InstructionsGiven | null): string | null => {
  if (last?.unsure === true) return inPart;
  const known = (last && wasRead(session, last) ? last.now : last?.before) ?? null;
  return known !== null && wasCompacted(session, last) ? inPart : known;
};

const wordsOf = ({ words, onceCompacted }: Standing, isCompacted: boolean): string =>
  isCompacted && onceCompacted !== undefined ? `${words}\n\n${onceCompacted}` : words;

const noteOf = (session: SessionLog, { note }: Standing, wasSaid: boolean): Draft[] =>
  wasSaid || note === null ? [] : [session.entry('note', { text: note })];

interface WithMessage {
  readonly words: string;
  readonly entries: readonly Draft[];
  // The agent may have nothing of it, not even an older text.
  readonly isAnew: boolean;
}

// What goes in front of this message, and that it does for the log. Nothing if the agent goes by it already.
const withMessage = (
  session: SessionLog,
  one: Standing,
  { message, hasReadNothing }: { message: string; hasReadNothing: boolean },
): WithMessage | undefined => {
  const now = markOf(one.text);
  const { turn, contextCompacted = null } = session.state() ?? {};
  const last = lastOf(session, one.name);
  const before = hasReadNothing ? null : knownTo(session, last);
  if (now === before || !turn) return undefined;
  // It was said when the message was sent that the agent did not read, or perhaps did not.
  const wasSaid = last?.now === now && (last.unsure === true || !wasRead(session, last));
  const place = { message, turn: turn.id, compacted: contextCompacted, unsure: null };
  return {
    words: wordsOf(one, before !== null && wasCompacted(session, last)),
    // Perhaps it never got the first one either.
    isAnew: before === null || (last?.unsure === true && last.before === null),
    entries: [
      ...noteOf(session, one, wasSaid),
      session.change(changeTo(one, { now, before, ...place })),
    ],
  };
};

// What an earlier history had is not known to the agent from here on, also once the next message is read.
const forgotten = (session: SessionLog, { name }: Standing): readonly Draft[] =>
  lastOf(session, name) === null ? [] : [session.change({ [name]: null })];

// The same for an agent that just compacted its context. That it got them is to be written once its size
// is known. They are noted with a message that it has read, by which a crash tells whether they were.
const afterCompact = (
  session: SessionLog,
  one: Standing,
  place: Place,
): { readonly words: string; readonly entries: (compacted: number) => readonly Draft[] } => {
  const now = markOf(one.text);
  const isKnown = lastOf(session, one.name)?.now === now;
  return {
    words: wordsOf(one, true),
    entries: (compacted) => [
      ...noteOf(session, one, isKnown),
      session.change(changeTo(one, { now, before: inPart, ...place, compacted, unsure: null })),
    ],
  };
};

// Nobody can tell whether the agent still has what went with these messages. It goes again: twice does
// no harm, and without it the agent would go on as if there were nothing.
const doubted = (
  session: SessionLog,
  isDoubted: (message: string) => boolean = () => true,
): Partial<SessionState> => {
  const { card, instructions } = session.state() ?? {};
  return {
    ...(card && isDoubted(card.message) && { card: { ...card, unsure: true } }),
    ...(instructions &&
      isDoubted(instructions.message) && { instructions: { ...instructions, unsure: true } }),
  };
};

// What an agent was given of all that holds for it, and when it needs that again (4-session-life, 3.8).
export const standingWords = {
  lastOf,
  wasRead,
  withMessage,
  forgotten,
  afterCompact,
  doubted,
};
