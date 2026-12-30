import type { InstructionsGiven } from '@flux/protocol';
import { createHash } from 'node:crypto';

import type { SessionLog } from './session-log.ts';

// Tells one text from another. The text itself is in the setting, and not in every session.
const markOf = (text: string | null): string | null =>
  text === null ? null : createHash('sha256').update(text).digest('base64url');

const given = (text: string): string =>
  `This is from Flux. These are the instructions that the person has for all agents. They hold from now on, in place of any that Flux gave you before.\n\n<instructions>\n${text}\n</instructions>`;
const gone =
  'This is from Flux. The person has taken back the instructions for all agents that Flux gave you before. They do not hold any more.';

const noteOf = (text: string | null): string =>
  text === null
    ? 'The agent was told that your instructions for all agents do not hold any more.'
    : 'The agent was given your instructions for all agents.';

// Whether they went to the agent for good. If their message was not read, it is back in the queue, and
// the next one starts another turn.
const wasRead = (log: SessionLog, { message, turn }: InstructionsGiven): boolean =>
  turn !== log.state()?.turn?.id &&
  log.given().some((item) => item.id === message && item.turn === turn);

// What the agent and the chat are told of the instructions for all agents (4-session-life, 3.8).
export const instructionWords = {
  // They were in a context that was compacted, or went with a message that may not have been read, so
  // nobody knows how much of them the agent has.
  inPart: 'old',
  markOf,
  given,
  gone,
  noteOf,
  wasRead,
};
