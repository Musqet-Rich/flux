import type { AgentMessage } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import { beginNotes } from '../notes/begin-notes.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import type { Steering } from './steering.ts';
import type { GivenMessage } from './turn-entries.ts';
import { wordsForAgent } from './words-for-agent.ts';

interface Around {
  readonly parts: Pick<SessionParts, 'log' | 'attachments' | 'notes'>;
  readonly log: SessionLog;
  readonly waiting: Pick<Steering['waiting'], 'given'>;
  readonly hasReadNothing: boolean;
}

// The message that starts a turn as the agent gets it, with all that goes in front of it, and what has
// to be in the log before it does.
export const messageOf = (
  { parts, log, waiting, hasReadNothing }: Around,
  { item, message, toKnow = [], beside }: GivenMessage,
): Required<Pick<AgentMessage, 'text' | 'pictures'>> & { readonly entries: readonly Draft[] } => {
  // What goes in front may name the file.
  beginNotes(parts, log.session);
  const { text, pictures } = waiting.given(message);
  const before = toKnow.map((one) => ({ item: one.item, ...waiting.given(one.message) }));
  const words = wordsForAgent(parts, log, {
    ...item,
    text,
    hasReadNothing,
    beside,
    toKnow: before.map((one) => ({
      id: one.item.id,
      from: one.item.from,
      sentTo: one.item.sentTo,
      text: one.text,
    })),
  });
  return { ...words, pictures: [...before.flatMap((one) => one.pictures), ...pictures] };
};
