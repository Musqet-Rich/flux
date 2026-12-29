// The box's end of one line, made from the protocol package as a real box is. Not a test itself.
import type { Answered, Candidate, ChannelMessage } from '@flux/protocol';
import { channelMessage, handshake } from '@flux/protocol';

import type { ScriptedBox } from './scripted-box.ts';
import { Inbox } from './inbox.ts';

export type Bytes = Uint8Array<ArrayBuffer>;

export interface Way {
  send: (sealed: Bytes) => void;
  // Throws the guest out.
  drop: () => void;
  // The relay says that the box has left.
  leave: () => void;
}

export class BoxEnd {
  // What the app said, once opened.
  readonly got = new Inbox<ChannelMessage>();
  // The id of whoever called.
  caller = '';
  isOver = false;
  // Who wants in, if the box is pairing.
  candidate: Candidate | undefined;
  readonly #box: ScriptedBox;
  readonly #way: Way;
  #answered: Answered | undefined;
  #last: Promise<void> = Promise.resolve();

  constructor(box: ScriptedBox, way: Way) {
    this.#box = box;
    this.#way = way;
  }

  data(sealed: Bytes): Promise<void> {
    this.#last = this.#after(this.#last, sealed);
    return this.#last;
  }

  async say(message: object): Promise<void> {
    if (this.#answered === undefined) throw new Error('nobody has called yet');
    // The line may have ended meanwhile, which is for the test to look at.
    const sealed = await this.#answered.channel.seal(JSON.stringify(message)).catch(() => null);
    if (sealed !== null && !this.isOver) this.#way.send(sealed);
  }

  // The list of the box in one message, with whatever else is said.
  list(more: object = {}): Promise<void> {
    return this.say({ type: 'members', records: this.#box.records, ...more });
  }

  // The box itself leaves the relay.
  leave(): void {
    this.isOver = true;
    this.#way.leave();
  }

  end(): void {
    if (this.isOver) return;
    this.isOver = true;
    this.#way.drop();
  }

  async #after(last: Promise<void>, sealed: Bytes): Promise<void> {
    await last;
    try {
      await (this.#answered === undefined ? this.#hello(sealed) : this.#take(sealed));
    } catch {
      this.end();
    }
  }

  async #hello(data: Bytes): Promise<void> {
    const caller = await handshake.receive(data);
    if (caller.type !== 'caller') return;
    const { pair, pairing } = this.#box;
    const answered = await (pairing === undefined ? caller.answer(pair) : pairing.answer(caller));
    if (answered?.type !== 'secured') {
      this.end();
      return;
    }
    this.caller = caller.id;
    this.#answered = answered;
    this.#way.send(answered.hello);
  }

  async #take(sealed: Bytes): Promise<void> {
    const text = (await this.#answered?.channel.open(sealed)) ?? '';
    const reading = channelMessage(text);
    if (!reading.ok) throw new Error(reading.refusal);
    const isFirst = this.got.all.length === 0;
    if (isFirst && this.#answered !== undefined && this.#box.pairing !== undefined) {
      this.candidate = await this.#box.pairing.check(this.#answered, text);
      if (this.candidate === undefined) this.end();
    }
    this.got.put(reading.value);
    if (isFirst) await this.#box.welcome(this);
    this.#box.heard(reading.value, this);
  }
}
