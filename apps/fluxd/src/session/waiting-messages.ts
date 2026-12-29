import type { Message, QueueItem } from '@flux/protocol';

import type { PicturesTaken } from '../agent/agent.ts';
import { dueMessages } from './due-messages.ts';
import { wordOfLate } from './word-of-late.ts';
import { type GivenFiles, givenFiles } from './given-files.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';

// What waits in a session, with the files that came with it: which of it the agent may have by now,
// and what the agent gets of each.
export class WaitingMessages {
  readonly #parts: SessionParts;
  readonly #log: SessionLog;
  readonly #taken: PicturesTaken | undefined;

  // `taken`: the pictures that the agent takes.
  constructor(parts: SessionParts, log: SessionLog, taken: PicturesTaken | undefined) {
    this.#parts = parts;
    this.#log = log;
    this.#taken = taken;
  }

  due(): readonly QueueItem[] {
    return dueMessages(this.#parts, this.#log).due;
  }

  // For the person, once, if files are late.
  word(): string | undefined {
    const { lateSince } = dueMessages(this.#parts, this.#log);
    return lateSince === undefined ? undefined : wordOfLate(this.#log, lateSince);
  }

  // From here on its files stay for as long as the session does. Nothing if not all of them are here.
  // Throws if one cannot be read any more.
  take(message: Message): GivenFiles | undefined {
    const isHere = this.#parts.attachments.take(this.#log.session, message.attachments ?? []);
    return isHere ? this.given(message) : undefined;
  }

  given(message: Message): GivenFiles {
    return givenFiles(message, this.#parts.attachments, this.#taken);
  }
}
