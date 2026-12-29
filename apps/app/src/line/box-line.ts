import type { Call, Called, ChannelMessage, Frame, KeyPair, SecureChannel } from '@flux/protocol';
import { channelMessage, handshake, relayMessage, roomPath, SecureError } from '@flux/protocol';

import { listMessages } from './list-messages.ts';
import type { Box } from './member-list.ts';
import { Pulse } from './pulse.ts';
import type { WhyOver } from './why-over.ts';

type Bytes = Uint8Array<ArrayBuffer>;
type Of<T extends ChannelMessage['type']> = Extract<ChannelMessage, { type: T }>;

// For a browser that is no member yet (3-security, 3.1).
export interface AsNewcomer {
  // From the link.
  secret: string;
  // What it calls itself.
  name: string;
  // To be compared with those at the box. Once at most.
  digits: (digits: string) => void;
}

export interface BoxLineOptions {
  // Scheme, host and port of the relay.
  relay: string;
  own: KeyPair;
  box: Box;
  // The records this app passes on, asked for when the box has shown who it is.
  records: () => readonly string[];
  // Records from the box, and when it first heard of each member. Waited for before the next message.
  brought: (records: readonly string[], heard?: Record<string, number>) => Promise<void>;
  // Both lists are exchanged. Frames can go.
  up: () => void;
  frame: (frame: Frame) => void;
  // It has ended, and not by `close`. Last, once, and never before the constructor has returned.
  over: (why: WhyOver) => void;
  // It is then up once the operator has let it in, and none of our records go out.
  newcomer?: AsNewcomer | undefined;
}

// A type that nobody knows, and so is ignored.
const stillHere = JSON.stringify({ type: 'wait' });
// Bytes that have come and are not dealt with yet. The relay keeps 8 MiB for one guest, so more is
// not a box that has much to say.
const mostWaiting = 32 * 1_048_576;

const isTooLong = (error: unknown): boolean =>
  error instanceof SecureError && error.code === 'too_long';

const dial = (relay: string, box: string): WebSocket | undefined => {
  try {
    const socket = new WebSocket(relay.replace(/^http/u, 'ws') + roomPath.of(box));
    socket.binaryType = 'arraybuffer';
    return socket;
  } catch {
    return undefined;
  }
};

// One connection to one box through the relay, from dialling to its end (3-security, 2.3 and 2.4).
//
// The relay is not trusted. All it can do is end this: whatever it leaves out, repeats, reorders or
// makes up is a frame that does not open. And nothing here says why, but to the page itself.
export class BoxLine {
  readonly #options: BoxLineOptions;
  readonly #socket: WebSocket | undefined;
  readonly #pulse: Pulse;
  #hasJoined = false;
  #call: Call | undefined;
  #channel: SecureChannel | undefined;
  // The box has shown that it holds its key.
  #hasProved = false;
  #isUp = false;
  #isOver = false;
  #waiting = 0;
  #last: Promise<void> = Promise.resolve();
  #sent: Promise<void> = Promise.resolve();

  constructor(options: BoxLineOptions) {
    this.#options = options;
    this.#pulse = new Pulse({
      say: () => {
        this.#say(stillHere);
      },
      over: () => {
        this.#end({ why: 'lost' });
      },
    });
    this.#socket = dial(options.relay, options.box.id);
    if (this.#socket === undefined) {
      queueMicrotask(() => {
        this.#end({ why: 'unreachable' });
      });
      return;
    }
    this.#listen(this.#socket);
  }

  // Only once it is up.
  send(frame: Frame): void {
    this.#say(JSON.stringify(frame));
  }

  // More records. Only once it is up, as the whole list goes before that.
  tell(records: readonly string[]): void {
    for (const message of listMessages(records)) this.#say(message);
  }

  close(): void {
    if (this.#isOver) return;
    this.#isOver = true;
    this.#pulse.stop();
    this.#channel?.close();
    this.#socket?.close();
  }

  // Closes it once all that was said has gone out.
  async leave(): Promise<void> {
    await this.#sent;
    this.close();
  }

  // The page is looked at again, or has a new network, on which an old connection is dead.
  returned(hasNewNetwork: boolean): void {
    if (hasNewNetwork) this.#end({ why: 'lost' });
    else this.#pulse.returned();
  }

  #end(why: WhyOver): void {
    if (this.#isOver) return;
    this.close();
    this.#options.over(why);
  }

  #listen(socket: WebSocket): void {
    socket.addEventListener('open', () => {
      this.#hasJoined = true;
      this.#pulse.heard();
      socket.send(JSON.stringify({ v: 3, role: 'guest' }));
    });
    socket.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
      this.#last = this.#after(this.#last, data);
    });
    // What came before it is dealt with first: it may say why.
    socket.addEventListener('close', () => {
      void this.#gone();
    });
  }

  async #gone(): Promise<void> {
    await this.#last;
    this.#end({ why: this.#hasJoined ? 'lost' : 'unreachable' });
  }

  // One message after the other, in the order they came. Nothing in one can throw out of here.
  async #after(last: Promise<void>, data: unknown): Promise<void> {
    const size = data instanceof ArrayBuffer ? data.byteLength : String(data).length;
    this.#waiting += size;
    if (this.#waiting > mostWaiting) this.#end({ why: 'lost' });
    await last;
    try {
      if (this.#isOver) return;
      if (data instanceof ArrayBuffer) await this.#sealed(new Uint8Array(data));
      else await this.#told(data);
    } catch {
      this.#end({ why: 'lost' });
    } finally {
      this.#waiting -= size;
    }
  }

  // From the relay itself. Of what it can say, only this matters to a guest.
  async #told(text: unknown): Promise<void> {
    const reading = relayMessage.fromRelay(text);
    if (!reading.ok) return;
    const { value } = reading;
    if (value.type === 'joined') await this.#hello();
    else if (value.type === 'no_host') this.#end({ why: 'away' });
    else if (value.type === 'host_left') this.#end({ why: 'left' });
    // The box has come again, and knows nothing of this line.
    else if (value.type === 'host_joined') this.#end({ why: 'lost' });
    else if (value.type === 'not_joined') {
      this.#end({ why: value.error === 'bad_version' ? 'other_version' : 'lost' });
    }
  }

  async #hello(): Promise<void> {
    if (this.#call !== undefined) return;
    const { own, box } = this.#options;
    this.#call = await handshake.call(own, box.key);
    if (this.#isOver) return;
    this.#pulse.heard();
    this.#socket?.send(this.#call.hello);
  }

  async #sealed(data: Bytes): Promise<void> {
    if (this.#channel === undefined) {
      await this.#answered(data);
      return;
    }
    const text = await this.#channel.open(data);
    if (this.#isOver) return;
    this.#pulse.heard();
    if (!this.#hasProved) {
      // Only now is it sure who reads this.
      this.#hasProved = true;
      if (this.#options.newcomer === undefined) this.#sayList();
    }
    const message = channelMessage(text);
    if (message.ok) await this.#hear(message.value);
    else this.#end({ why: 'lost' });
  }

  async #answered(hello: Bytes): Promise<void> {
    const called = await this.#call?.finish(hello);
    if (this.#isOver) return;
    if (called?.type !== 'secured') {
      this.#end({ why: called?.type === 'other_version' ? 'other_version' : 'lost' });
      return;
    }
    this.#channel = called.channel;
    this.#pulse.heard();
    if (this.#options.newcomer !== undefined) {
      await this.#introduce(called, this.#options.newcomer);
      return;
    }
    // The hello proves nothing, so this holds nothing (3-security, 2.3).
    this.#say(JSON.stringify({ type: 'members', records: [], more: true }));
  }

  // The digits are shown only once `pair` is sent, and from then on the operator has all the time.
  async #introduce(called: Called, { secret, name, digits }: AsNewcomer): Promise<void> {
    const made = await called.pair({ secret, name, as: 'app' });
    if (this.#isOver) return;
    this.#socket?.send(made.frame);
    this.#pulse.up();
    digits(made.digits);
  }

  async #hear(message: ChannelMessage): Promise<void> {
    switch (message.type) {
      case 'members':
        await this.#members(message);
        break;
      case 'removed':
        this.#end({ why: 'removed' });
        break;
      case 'refused':
        this.#end({ why: 'refused', see: message.see });
        break;
      case 'hello':
      case 'req':
      case 'res':
      case 'live':
        // The list comes first.
        if (this.#isUp) this.#pass(message);
        else this.#end({ why: 'lost' });
        break;
      case 'not_paired':
        if (this.#options.newcomer !== undefined) this.#end({ why: 'not_paired' });
        break;
      // For a box. And `wait`, which only says that the box is there.
      case 'pair':
      case 'unknown':
    }
  }

  async #members({ records, more, heard }: Of<'members'>): Promise<void> {
    await this.#options.brought(records, heard);
    if (this.#isOver || this.#isUp || more === true) return;
    this.#isUp = true;
    this.#pulse.up();
    this.#options.up();
  }

  // Outside of all that is caught here: a fault above is not one of the line.
  #pass(frame: Frame): void {
    queueMicrotask(() => {
      if (!this.#isOver) this.#options.frame(frame);
    });
  }

  #sayList(): void {
    for (const message of listMessages(this.#options.records())) this.#say(message);
  }

  #say(message: string): void {
    this.#pulse.said();
    this.#sent = this.#sealAndSend(message);
  }

  // The channel gives frames back in the order they were asked for, so they go out in it.
  async #sealAndSend(message: string): Promise<void> {
    try {
      const sealed = await this.#channel?.seal(message);
      if (sealed !== undefined && !this.#isOver) this.#socket?.send(sealed);
    } catch (error) {
      // One that no box would take is dropped, and the line is as good as before.
      if (!isTooLong(error)) this.#end({ why: 'lost' });
    }
  }
}
