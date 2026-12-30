import type { InstructionsGiven } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import { chatInFront } from './chat-in-front.ts';
import { instructionWords } from './instruction-words.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { settingOf } from './setting-of.ts';

interface Next {
  readonly id: string;
  // As the person wrote it, with what is said of its files.
  readonly text: string;
  // Nothing of this session is in the history that the agent goes on with.
  readonly hasReadNothing: boolean;
}

interface Words {
  readonly text: string;
  readonly entries: readonly Draft[];
}

const { inPart, markOf, given, gone, noteOf, wasRead } = instructionWords;
const next = 'The message for you now:';

// A command of the agent counts as one only at the start of a message. A path is none.
const isCommand = (text: string): boolean => /^\s*\/[\w:-]+(?:\s|$)/u.test(text);

// The mark of what the agent goes by, or null if it has none.
const knownTo = (log: SessionLog, last: InstructionsGiven | undefined): string | null => {
  if (last?.unsure === true) return inPart;
  const known = (last && wasRead(log, last) ? last.now : last?.before) ?? null;
  const wasCompacted = (log.state()?.contextCompacted ?? null) !== (last?.compacted ?? null);
  return known !== null && wasCompacted ? inPart : known;
};

// What the agent gets for the message that starts a turn, and what has to be in the log before it does.
// In front of the message goes the chat, if the agent knows nothing of it. Before all that go the
// instructions for all agents: once for each change of their text, and again if they are not in its
// context any more (4-session-life, 3.8).
export const wordsForAgent = (
  parts: Pick<SessionParts, 'log' | 'attachments'>,
  session: SessionLog,
  { id, text, hasReadNothing }: Next,
): Words => {
  const whole = hasReadNothing ? chatInFront(parts, session, { id, text }) : text;
  const wanted = settingOf(parts.log, { sort: 'instructions' });
  const now = markOf(wanted);
  const { turn, contextCompacted, instructions } = session.state() ?? {};
  const last = instructions ?? undefined;
  const before = hasReadNothing ? null : knownTo(session, last);
  if (now === before || !turn || isCommand(whole)) {
    // What an earlier history had is not known to the agent from here on, also once this one is read.
    const isForgotten = hasReadNothing && last !== undefined;
    return { text: whole, entries: isForgotten ? [session.change({ instructions: null })] : [] };
  }
  // It was said when the message was sent that the agent did not read, or perhaps did not.
  const wasSaid = last?.now === now && (last.unsure === true || !wasRead(session, last));
  const change = {
    now,
    before,
    message: id,
    turn: turn.id,
    compacted: contextCompacted ?? null,
    unsure: null,
  };
  return {
    text: [wanted === null ? gone : given(wanted), next, whole].join('\n\n'),
    entries: [
      ...(wasSaid ? [] : [session.entry('note', { text: noteOf(wanted) })]),
      session.change({ instructions: change }),
    ],
  };
};
