import type { Caller, ChannelMessage, Frame, SecureChannel } from '@flux/protocol';
import { channelMessage } from '@flux/protocol';

import { listMessages } from '../members/list-messages.ts';
import type { ListPart } from '../members/member-news.ts';
import type { Members } from '../members/members.ts';
import { typeOf } from '../members/type-of.ts';
import type { Line, Stranger } from '../pairing/line.ts';
import type { Greeted } from './greet-caller.ts';
import type { Answering, MemberLine, Serve } from './member-line.ts';
import { longestMessage } from './longest-message.ts';
import { MessageTooLongError } from './message-too-long-error.ts';

type Bytes = Uint8Array<ArrayBuffer>;

export interface GuestLineOptions {
  members: Members;
  by: MemberLine['by'];
  // What its first message comes to.
  greet: (data: Bytes) => Promise<Greeted>;
  // This box.
  self: string;
  // `left` is called once, when it does not wait here any more.
  send: (sealed: Bytes, left: () => void) => void;
  // The guest is to be thrown out.
  drop: () => void;
  // It has shown that it holds the key of this member.
  proved: (id: string) => void;
  // A member brought these records.
  brought: (from: string, records: readonly string[]) => Promise<void>;
  serve: Serve;
  // It says that this box was removed.
  saidRemoved: (by: string) => void;
  // Where somebody goes whom the list of members does not know.
  stranger: (caller: Caller, line: Line) => Stranger;
  warn: (sentence: string) => void;
}

// Who has not shown who it is by then is dropped (2-messages-versions, 2.2).
const provesWithin = 10;
// Each side says something at least every 30 seconds, and gives up on 75 of silence (2.3).
const saysEvery = 25;
const silentSeconds = 75;
// A type that nobody knows, and so is ignored.
const stillHere = JSON.stringify({ type: 'wait' });
// What may wait for one guest: as much as the relay keeps for it.
const mostWaiting = 8 * 1_048_576;
const eachCosts = 1024;

// One guest of the room, from when it joined to its end (3-security, 2.3 and 2.4): its hello, its
// first frame, both lists of members, and then the frames. A box that was called is at the other end of
// one too.
//
// Whether it is served is asked again after everything that is waited for, as its member may have
// been removed meanwhile. Nothing it sends can throw out of here: the line ends.
export class GuestLine {
  readonly #options: GuestLineOptions;
  #id: string | undefined;
  #channel: SecureChannel | undefined;
  // As long as it is with the pairing desk, which minds it alone.
  #stranger: Stranger | undefined;
  #hasProved = false;
  #answering: Answering | undefined;
  #isOver = false;
  // Seconds since it joined, and since it was heard.
  #age = 0;
  #silent = 0;
  // Bytes that have not left.
  #waiting = 0;
  #last: Promise<void> = Promise.resolve();

  constructor(options: GuestLineOptions) {
    this.#options = options;
  }

  // The member it is, once that is proved.
  get member(): string | undefined {
    return this.#hasProved ? this.#id : undefined;
  }

  get silent(): number {
    return this.#silent;
  }

  // One after the other, in the order they came.
  data(sealed: Bytes): Promise<void> {
    this.#last = this.#after(this.#last, sealed);
    return this.#last;
  }

  // The list of members has changed.
  judge(): void {
    if (this.#hasProved && !this.#isServed()) void this.#refuse();
  }

  // New records, or the whole list.
  tell(part: ListPart): void {
    for (const message of listMessages(part)) void this.#say(message);
  }

  tick(): void {
    if (this.#stranger) return;
    this.#age += 1;
    this.#silent += 1;
    const isLate = this.#hasProved ? this.#silent >= silentSeconds : this.#age >= provesWithin;
    if (isLate) this.end();
    else if (this.#age % saysEvery === 0) void this.#say(stillHere);
  }

  // Throws it out.
  end(): void {
    if (this.#isOver) return;
    this.gone();
    this.#options.drop();
  }

  // It has left.
  gone(): void {
    this.#isOver = true;
    // Frames that wait already are not opened any more.
    this.#channel?.close();
    this.#stranger?.gone();
    this.#leave();
  }

  #isServed(): boolean {
    return this.#id !== undefined && this.#options.members.standing(this.#id) === 'served';
  }

  // Whoever answers it hears nothing more.
  #leave(): void {
    try {
      this.#answering?.gone();
    } catch {
      this.#options.warn('something went wrong when a device or box had disconnected.');
    }
  }

  async #after(last: Promise<void>, sealed: Bytes): Promise<void> {
    await last;
    try {
      await this.#take(sealed);
    } catch {
      this.end();
    }
  }

  async #take(sealed: Bytes): Promise<void> {
    if (this.#stranger) {
      this.#stranger.data(sealed);
      return;
    }
    if (this.#channel === undefined) {
      await this.#hello(sealed);
      return;
    }
    const text = await this.#channel.open(sealed);
    this.#silent = 0;
    const isFirst = !this.#hasProved;
    this.#hasProved = true;
    if (!this.#isServed()) {
      await this.#refuse();
      return;
    }
    const message = channelMessage(text);
    if (!message.ok) {
      this.end();
      return;
    }
    if (isFirst) this.#welcome();
    await this.#hear(message.value);
  }

  async #hello(data: Bytes): Promise<void> {
    const greeted = await this.#options.greet(data);
    // It may have left meanwhile. And what is no hello may have been sent for the connection we had
    // before, so the hello for this one is still to come (2-messages-versions, 2.2).
    if (this.#isOver || greeted.type === 'bad') return;
    if (greeted.type === 'stranger') {
      this.#handOver(greeted.caller);
      return;
    }
    if (greeted.hello) this.#send(greeted.hello);
    if (greeted.type === 'refused') {
      this.end();
      return;
    }
    this.#id = greeted.id;
    this.#channel = greeted.channel;
    if (greeted.first !== undefined) void this.#say(greeted.first);
  }

  // To the desk, which closes the line at once unless a pairing is open (3-security, 3.1).
  #handOver(caller: Caller): void {
    this.#stranger = this.#options.stranger(caller, {
      send: this.#send.bind(this),
      close: this.end.bind(this),
      joined: (channel) => {
        this.#stranger = undefined;
        this.#id = caller.id;
        this.#channel = channel;
        this.#hasProved = true;
        // From here on it is a member like any other, and this box does not serve a limited one yet.
        if (typeOf(this.#options.members, caller.id) === 'limited') this.end();
        else this.#welcome();
      },
    });
  }

  #welcome(): void {
    const { members, proved } = this.#options;
    if (this.#id === undefined) return;
    proved(this.#id);
    this.tell(members.listFor(this.#id));
  }

  async #hear(message: ChannelMessage): Promise<void> {
    switch (message.type) {
      case 'members':
        await this.#options.brought(this.#id ?? '', message.records);
        // It may have left, or been removed by its own list.
        if (this.#isOver || message.more === true || !this.#isServed()) return;
        this.#answering ??= this.#serve();
        // `serve` itself may have ended the line.
        if (this.#isOver) this.#leave();
        break;
      case 'hello':
      case 'req':
      case 'res':
      case 'live':
        // The list comes first.
        if (this.#answering === undefined) this.end();
        else this.#answer(this.#answering, message);
        break;
      case 'removed':
        this.#options.saidRemoved(this.#id ?? '');
        break;
      // From a newcomer, or a box: a member has no use for them.
      case 'pair':
      case 'not_paired':
      case 'refused':
      case 'unknown':
    }
  }

  // A fault in it is ours and not the guest's, also a message too long to be sent. It ends the line,
  // and the operator hears of it.
  #answer(answering: Answering, frame: Frame): void {
    try {
      answering.frame(frame);
    } catch {
      this.#options.warn('a device or box could not be answered, and has to connect again.');
      this.end();
    }
  }

  #serve(): Answering {
    const id = this.#id ?? '';
    return this.#options.serve({
      id,
      type: typeOf(this.#options.members, id) === 'full' ? 'full' : 'app',
      by: this.#options.by,
      silent: () => this.#silent,
      send: (frame, left) => {
        const message = JSON.stringify(frame);
        if (Buffer.byteLength(message) > longestMessage) throw new MessageTooLongError();
        void this.#say(message, left);
      },
      close: this.end.bind(this),
    });
  }

  async #say(message: string, left = (): void => {}): Promise<void> {
    const channel = this.#channel;
    if (channel === undefined) return;
    const cost = Buffer.byteLength(message) + eachCosts;
    this.#waiting += cost;
    // It reads too slowly. Kept, this would grow without end.
    if (this.#waiting > mostWaiting) {
      this.end();
      return;
    }
    try {
      const sealed = await channel.seal(message);
      // What is sealed and not sent makes all that comes after it unreadable, so then it ends.
      if (this.#isServed()) {
        this.#send(sealed, () => {
          this.#waiting -= cost;
          // Not after the end, or what still waits would be asked by nobody.
          if (!this.#isOver) left();
        });
      } else this.end();
    } catch {
      this.end();
    }
  }

  // Its number may be somebody else's by now.
  #send(sealed: Bytes, left = (): void => {}): void {
    if (!this.#isOver) this.#options.send(sealed, left);
  }

  // Tells it why it is not served, and throws it out. If something is being sealed for it, that ends
  // the line first, and it hears why when it connects again.
  async #refuse(): Promise<void> {
    const { members, self } = this.#options;
    const isRemoved = this.#id !== undefined && members.standing(this.#id) === 'removed';
    const word = isRemoved ? { type: 'removed' } : { type: 'refused', see: self };
    const sealed = await this.#channel?.seal(JSON.stringify(word)).catch(() => null);
    if (sealed) this.#send(sealed);
    this.end();
  }
}
