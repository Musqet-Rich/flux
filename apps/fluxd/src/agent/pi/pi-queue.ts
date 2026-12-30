import { list } from '../list.ts';
import { must } from './must.ts';
import { type InTurn, oneAtATime } from './one-at-a-time.ts';
import type { PiMessages, Queued } from './pi-messages.ts';
import type { PiRequests } from './pi-requests.ts';
import type { PiStream } from './pi-stream.ts';

export interface PiQueueParts {
  readonly ask: PiRequests['ask'];
  readonly messages: PiMessages;
  readonly stream: PiStream;
}

interface Emptied {
  readonly queued: readonly Queued[];
  readonly later: readonly string[];
}

const wordsIn = (value: unknown): readonly string[] =>
  list(value).filter((one) => typeof one === 'string');

// The queue of Pi, which can only be emptied as a whole. It says what was still in it, so one that is
// not named was taken already, and cannot be taken back any more. The others are given again, in the
// same order. Nothing else is asked of the queue in between, so none is lost and none is there twice,
// also when Pi takes one, or ends its turn, at that very moment.
// Before a compaction between two requests Pi has taken what it reads after it, and still names it. So
// what it says then is believed only once that is over.
export class PiQueue {
  readonly #parts: PiQueueParts;
  // What must not overlap: whatever takes a message to Pi or back, and a compaction.
  readonly inTurn: InTurn = oneAtATime();
  // How often it is being emptied for a stop. Until that is over nothing is given again, as Pi would begin
  // a new turn with it.
  #stops = 0;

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
      await this.#parts.stream.compacting?.promise;
      if (this.#parts.messages.get(id)?.state !== 'queued') return false;
      const { queued, later } = await this.#empty((one) => one === id || this.#stops > 0);
      await this.#again(queued);
      // From extensions of the person, as Flux puts nothing there.
      await this.#giveBack(later, 'followUp');
      return this.#parts.messages.get(id)?.state === 'dropped';
    });
  }

  // As that, for all that is unread, whoever it is from. What Pi does not have is dropped at once.
  // `abort` ends a compaction that began only now.
  async clear(abort: () => Promise<unknown>): Promise<void> {
    this.#stops += 1;
    try {
      for (const id of this.#parts.messages.unread()) this.#dropHeld(id);
      await this.inTurn(() => this.#empty(() => true, abort));
    } finally {
      this.#stops -= 1;
    }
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

  // Takes what Pi still had out of its queue, and drops the ones that are not to be given again.
  async #empty(
    isUnwanted: (id: string) => boolean,
    hurry?: () => Promise<unknown>,
  ): Promise<Emptied> {
    const { ask, messages, stream } = this.#parts;
    const hold = ({ queued, later }: Emptied): Emptied => {
      const left = queued.filter(
        ({ id }) => id === undefined || messages.get(id)?.state === 'queued',
      );
      for (const { id } of left) {
        const message = id === undefined ? undefined : messages.get(id);
        if (!message) continue;
        message.state = 'held';
        if (isUnwanted(message.id)) this.#dropHeld(message.id);
      }
      return { queued: left, later };
    };
    const { emptied, during } = await ask('clear_queue', {}, (answer) => {
      const { steering, followUp } = must(answer);
      const named = { queued: messages.inQueue(wordsIn(steering)), later: wordsIn(followUp) };
      const { compacting } = stream;
      // At the moment it says so: whatever it says next is about an empty queue.
      return { emptied: compacting ? named : hold(named), during: compacting };
    });
    if (!during) return emptied;
    await hurry?.();
    await during.promise;
    // It says what it reads right after the compaction, so before it answers this.
    await ask('get_state', {}, () => {});
    return hold(emptied);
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
    if (message === undefined || this.#stops > 0) return;
    await this.#parts.ask('prompt', { message, streamingBehavior }, () => {});
    await this.#giveBack(rest, streamingBehavior);
  }
}
