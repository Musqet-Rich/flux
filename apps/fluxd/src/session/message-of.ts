import type { QueueItem } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { AgentMessage } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import { beginNotes } from '../notes/begin-notes.ts';
import type { Handover } from '../team/handover.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import type { Steering } from './steering.ts';
import type { GivenMessage } from './turn-entries.ts';
import { wordsForAgent } from './words-for-agent.ts';

interface Around {
  readonly parts: Pick<SessionParts, 'log' | 'attachments' | 'notes' | 'box'>;
  readonly log: SessionLog;
  readonly waiting: Pick<Steering['waiting'], 'given'>;
  readonly hasReadNothing: boolean;
}

// The item once more, naming what the handover says as well. If it is not read after all, it comes back or
// goes, and names nothing then.
const naming = (log: SessionLog, { id }: QueueItem, { reports }: Handover): Draft[] => {
  const body = log.given().find((one) => one.id === id);
  if (!body || reports.length === 0) return [];
  const isNamed = new Set(reports.map((one) => one.id));
  const others = (body.reports ?? []).filter((one) => !isNamed.has(one.id));
  return [log.entry('queue', { ...body, reports: [...others, ...reports] })];
};

// The message that starts a turn as the agent gets it, with all that goes in front of it, and what has
// to be in the log before it does.
export const messageOf = (
  { parts, log, waiting, hasReadNothing }: Around,
  given: GivenMessage,
): Required<Pick<AgentMessage, 'text' | 'pictures'>> & { readonly entries: readonly Draft[] } => {
  const { item, message, toKnow = [], beside } = given;
  // What goes in front may name the file.
  beginNotes(parts, log.session);
  const { text, pictures } = waiting.given(message);
  const before = toKnow.map((one) => {
    const files = waiting.given(one.message);
    return { item: one.item, text: files.text, pictures: files.pictures };
  });
  const made = wordsForAgent(parts, log, {
    ...item,
    text,
    hasReadNothing,
    beside,
    isWake: fluxItem.isWake(item),
    handover: given.handover,
    toKnow: before.map((one) => ({
      id: one.item.id,
      from: one.item.from,
      sentTo: one.item.sentTo,
      text: one.text,
    })),
  });
  const { handover, ...words } = made;
  // For another agent, if this one does not take it: by then the log says that its reports were given.
  given.handover = handover;
  return {
    ...words,
    entries: [...words.entries, ...(handover ? naming(log, item, handover) : [])],
    pictures: [...before.flatMap((one) => one.pictures), ...pictures],
  };
};
