import type { Message, QueueItem } from '@flux/protocol';

import type { PicturesTaken } from '../agent/agent.ts';
import { dueMessages } from './due-messages.ts';
import { toKnow } from './to-know.ts';
import type { ToKnow } from './turn-entries.ts';
import { whoSpeaks } from './who-speaks.ts';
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

  // The orders that are only to be known and that go in front of a message that opens a turn, and those
  // that are too old by now. None in front of a command of the operator's, which would be none any more.
  toKnow({ from, message: opens }: QueueItem): { due: ToKnow[]; old: readonly QueueItem[] } {
    if (from === 'operator' && whoSpeaks.isCommand(opens?.text ?? '')) return { due: [], old: [] };
    const { due, old } = toKnow.pick(this.#log);
    const here = due.flatMap((item) => {
      const { message } = item;
      return message && this.take(message) ? [{ item, message }] : [];
    });
    return { due: here, old };
  }

  given(message: Message): GivenFiles {
    return givenFiles(message, this.#parts.attachments, this.#taken);
  }
}
