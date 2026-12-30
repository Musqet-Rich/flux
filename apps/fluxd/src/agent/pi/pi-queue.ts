import { list } from '../list.ts';
import { must } from './must.ts';
import { type InTurn, oneAtATime } from './one-at-a-time.ts';
import type { PiMessages, Queued } from './pi-messages.ts';
import type { PiAnswer, PiRequests } from './pi-requests.ts';
import type { PiStream } from './pi-stream.ts';

export interface PiQueueParts {
  readonly ask: PiRequests['ask'];
  readonly messages: PiMessages;
  readonly stream: PiStream;
}

const wordsIn = (value: unknown): readonly string[] =>
  list(value).filter((one) => typeof one === 'string');

// The queue of Pi, which can only be emptied as a whole. It says what was still in it, so one that is
// not named was taken already, and cannot be taken back any more. The others are given again, in the
// same order. Nothing else is asked of the queue in between, so none is lost and none is there twice,
// also when Pi takes one, or ends its turn, at that very moment.
export class PiQueue {
  readonly #parts: PiQueueParts;
  // What must not overlap: whatever takes a message to Pi or back, and a compaction.
  readonly inTurn: InTurn = oneAtATime();

  constructor(parts: PiQueueParts) {
    this.#parts = parts;
  }

  // Hands Pi a message that is held, after all that was asked of it before.
  give(id: string): Promise<void> {
    return this.inTurn(() => this.#hand(id));
  }

  // True only if Pi did not have it yet, or gave it back unread.
  async takeBack(id: string): Promise<boolean> {
    if (this.#dropHeld(id)) return true;
    // Nothing more can become of it.
    if (!this.#parts.messages.unread().includes(id)) return false;
    return this.inTurn(async () => {
      if (this.#parts.messages.get(id)?.state !== 'queued') return false;
      const { queued, later } = await this.#parts.ask('clear_queue', {}, (answer) =>
        this.#emptied(answer, id),
      );
      await this.#again(queued);
      // From extensions of the person, as Flux puts nothing there.
      await this.#giveBack(later, 'followUp');
      return this.#parts.messages.get(id)?.state === 'dropped';
    });
  }

  // As that, for all that is unread, whoever it is from. What Pi does not have is dropped at once.
  async clear(): Promise<void> {
    const { ask, messages, stream } = this.#parts;
    for (const id of messages.unread()) this.#dropHeld(id);
    await this.inTurn(() =>
      ask('clear_queue', {}, (answer) => {
        for (const { id } of messages.inQueue(wordsIn(must(answer)['steering']))) {
          if (id !== undefined) stream.drop(id);
        }
      }),
    );
  }

  async #hand(id: string): Promise<void> {
    const { ask, messages, stream } = this.#parts;
    const message = messages.get(id);
    if (message?.state !== 'held') return;
    message.state = 'sent';
    const isLater = await ask(
      'prompt',
      { message: message.text, streamingBehavior: 'steer' },
      (answer) => stream.answered(id, answer),
    );
    if (!isLater) return;
    await stream.compacting?.promise;
    await this.#hand(id);
  }

  #dropHeld(id: string): boolean {
    if (this.#parts.messages.get(id)?.state !== 'held') return false;
    this.#parts.stream.drop(id);
    return true;
  }

  // Takes what Pi still had, at the moment it says so: whatever it says next is about an empty queue.
  #emptied(
    answer: PiAnswer,
    dropped: string,
  ): { readonly queued: readonly Queued[]; readonly later: readonly string[] } {
    const { steering, followUp } = must(answer);
    const { messages } = this.#parts;
    const queued = messages.inQueue(wordsIn(steering));
    for (const { id } of queued) {
      const message = id === undefined ? undefined : messages.get(id);
      if (message) message.state = 'held';
    }
    this.#dropHeld(dropped);
    return { queued, later: wordsIn(followUp) };
  }

  async #again([first, ...rest]: readonly Queued[]): Promise<void> {
    if (!first) return;
    if (first.id === undefined) await this.#giveBack([first.text], 'steer');
    else await this.#hand(first.id);
    await this.#again(rest);
  }

  // Nobody waits for word of these.
  async #giveBack(
    texts: readonly string[],
    streamingBehavior: 'steer' | 'followUp',
  ): Promise<void> {
    const [message, ...rest] = texts;
    if (message === undefined) return;
    await this.#parts.ask('prompt', { message, streamingBehavior }, () => {});
    await this.#giveBack(rest, streamingBehavior);
  }
}
