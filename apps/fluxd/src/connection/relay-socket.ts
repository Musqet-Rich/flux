import type { FromRelay, KeyPair } from '@flux/protocol';
import {
  guestFrame,
  hostProof,
  limits,
  protocolVersion,
  relayMessage,
  roomPath,
} from '@flux/protocol';
import type { RawData } from 'ws';
// Node's own WebSocket says nothing of pings and cannot send one, so a relay that has gone would
// never be noticed. It cannot stop reading, or end without the other side, either.
// oxlint-disable-next-line eslint/no-restricted-imports
import { WebSocket } from 'ws';

import type { Room, RoomEvents } from './room.ts';

// Why a connection to the relay ended.
// - `replaced`: another program hosts the room with the same key.
// - `bad_version`: the relay is of another major version.
export type WhyOver = 'unreachable' | 'refused' | 'bad_version' | 'replaced' | 'lost';

export interface RelaySocketOptions {
  // `https://` or `http://`, without a path of its own.
  relay: URL;
  // The box whose room it is: this one, or another one with `isGuest`.
  box: string;
  own: KeyPair;
  // Joins as a guest. The one in the room is then the box itself, by the number 0, and only while it is
  // there.
  isGuest?: boolean;
  // We are in the room.
  hosting: (room: Room) => RoomEvents;
  // Last, and once, unless we closed it. `seconds`: from when the room was ours to when the relay was
  // last heard, so its silence does not count.
  over: (why: WhyOver, seconds: number) => void;
}

// To connect, prove the key and be let in.
const joinSeconds = 20;
// As at the relay (2-messages-versions, 2.2 and 2.3).
const pingSeconds = 25;
const silentSeconds = 75;
const goodbyeMs = 1000;
const megabyte = 1_048_576;
// What each message costs in memory besides its bytes. A relay that makes up guests without end and
// reads nothing would have us keep millions of small ones.
const eachCosts = 1024;
// What has come and is not dealt with. Above it the relay is not read from.
const mostUnread = 4 * megabyte;
// What waits for the relay, of all guests together.
const mostUnsent = 64 * megabyte;
const replacedCode = 4001;
const tooManyCalls = 429;
// The box in its own room, for a guest.
const theBox = 0;

const asText = (data: RawData): string => (Buffer.isBuffer(data) ? data.toString() : '');

// One connection to the relay, from its first message to its end. Nothing the relay does throws
// here: what makes no sense is ignored, and if it lets us wait the connection ends.
export class RelaySocket {
  readonly #options: RelaySocketOptions;
  readonly #socket: WebSocket;
  readonly #clock: NodeJS.Timeout;
  #room: RoomEvents | undefined;
  #hasProved = false;
  #isOver = false;
  #seconds = 0;
  #joined = 0;
  #heardAt = 0;
  #silent = 0;
  #unread = 0;
  #unsent = 0;

  constructor(options: RelaySocketOptions) {
    this.#options = options;
    const socket = new WebSocket(new URL(roomPath.of(options.box), options.relay), {
      maxPayload: limits.frame + 4,
      // Sealed frames do not get smaller.
      perMessageDeflate: false,
    });
    socket.binaryType = 'arraybuffer';
    this.#socket = socket;
    this.#listen();
    // Counted, and not measured by the clock of the machine, which can be set and stands still for
    // nobody while the machine sleeps.
    this.#clock = setInterval(() => {
      this.#tick();
    }, 1000);
  }

  close(): void {
    if (this.#isOver) return;
    this.#leave();
    const late = setTimeout(() => {
      this.#socket.terminate();
    }, goodbyeMs);
    // Or it would keep a program that stops.
    this.#socket.once('close', () => {
      clearTimeout(late);
    });
    this.#socket.close(1000);
  }

  #listen(): void {
    const socket = this.#socket;
    const { own, isGuest = false } = this.#options;
    socket.on('open', () => {
      this.#say({
        v: protocolVersion,
        ...(isGuest ? { role: 'guest' } : { role: 'host', key: own.publicKey }),
      });
    });
    if (isGuest) {
      socket.on('unexpected-response', (_, { statusCode }) => {
        this.#end(statusCode === tooManyCalls ? 'refused' : 'unreachable');
      });
    }
    socket.on('message', (data, isBinary) => {
      if (this.#isOver) return;
      this.#heard();
      if (!isBinary) this.#onText(asText(data));
      else if (data instanceof ArrayBuffer) this.#onData(new Uint8Array(data));
    });
    for (const sign of ['ping', 'pong'] as const) {
      socket.on(sign, () => {
        this.#heard();
      });
    }
    // Always followed by `close`, which says what we need.
    socket.on('error', () => {});
    socket.on('close', (code) => {
      const why = this.#room === undefined ? 'unreachable' : 'lost';
      this.#end(code === replacedCode ? 'replaced' : why);
    });
  }

  #onText(text: string): void {
    const reading = relayMessage.fromRelay(text);
    if (!reading.ok) return;
    const message = reading.value;
    if (message.type === 'joined') this.#join();
    else if (message.type === 'not_joined' && this.#room === undefined) {
      this.#end(message.error === 'bad_version' ? 'bad_version' : 'refused');
    } else if (this.#options.isGuest === true) this.#onBox(message.type);
    else if (message.type === 'prove') void this.#prove(message.key);
    else if (message.type === 'guest_joined') this.#room?.joined(message.guest);
    else if (message.type === 'guest_left') this.#room?.left(message.guest);
  }

  // One that comes again knows nothing of what was before.
  #onBox(type: FromRelay['type']): void {
    if (type === 'host_joined') this.#room?.joined(theBox);
    else if (type === 'host_left' || type === 'no_host') this.#room?.left(theBox);
  }

  #join(): void {
    if (this.#room !== undefined) return;
    this.#joined = this.#seconds;
    this.#room = this.#options.hosting(this.#asRoom());
    // The relay says at once if it is not.
    if (this.#options.isGuest === true) this.#room.joined(theBox);
  }

  // Once for each connection, or the relay could have as many answers as it likes.
  async #prove(question: string): Promise<void> {
    if (this.#hasProved) return;
    this.#hasProved = true;
    const proof = await hostProof.answer(this.#options.own, question).catch(() => null);
    if (typeof proof === 'string') this.#say({ proof });
    else this.#end('refused');
  }

  #onData(data: Uint8Array<ArrayBuffer>): void {
    const isGuest = this.#options.isGuest === true;
    const frame = isGuest ? { guest: theBox, sealed: data } : guestFrame.read(data);
    if (frame === undefined || this.#room === undefined) return;
    const cost = data.length + eachCosts;
    this.#unread += cost;
    if (this.#unread > mostUnread) this.#socket.pause();
    void this.#room.data(frame.guest, frame.sealed).then(() => {
      this.#unread -= cost;
      if (this.#unread <= mostUnread / 2) this.#socket.resume();
      return null;
    });
  }

  #asRoom(): Room {
    const isGuest = this.#options.isGuest === true;
    return {
      send: (guest, sealed, left) => {
        this.#send(isGuest ? sealed : guestFrame.write({ guest, sealed }), left);
      },
      drop: (guest) => {
        if (isGuest) this.#go();
        else this.#say({ type: 'drop', guest });
      },
    };
  }

  // A guest can only go itself. What it has said before that still leaves.
  #go(): void {
    if (this.#isOver) return;
    this.close();
    this.#options.over('lost', this.#heardAt - this.#joined);
  }

  #say(message: object): void {
    this.#send(JSON.stringify(message), () => {});
  }

  #send(data: string | Uint8Array, left: () => void): void {
    if (this.#isOver) {
      left();
      return;
    }
    const cost = data.length + eachCosts;
    this.#unsent += cost;
    let hadToWait = false;
    this.#socket.send(data, (error) => {
      // What the system takes at once says nothing: it does so for a while after the other side has
      // died.
      if (hadToWait && !(error instanceof Error)) this.#silent = 0;
      this.#unsent -= cost;
      left();
    });
    hadToWait = this.#socket.bufferedAmount > 0;
    // A relay that takes nothing. Dropping one guest would free nothing of this.
    if (this.#unsent > mostUnsent) this.#end('lost');
  }

  // While something waits for the relay, only taking it is a sign of life.
  #heard(): void {
    if (this.#socket.bufferedAmount > 0) return;
    this.#silent = 0;
    this.#heardAt = this.#seconds;
  }

  #tick(): void {
    this.#seconds += 1;
    if (this.#room === undefined) {
      if (this.#seconds >= joinSeconds) this.#end('unreachable');
      return;
    }
    // Then we are the ones who do not listen.
    this.#silent = this.#socket.isPaused ? 0 : this.#silent + 1;
    if (this.#silent >= silentSeconds) this.#end('lost');
    else if (this.#seconds % pingSeconds === 0) this.#socket.ping();
  }

  #end(why: WhyOver): void {
    if (this.#isOver) return;
    const seconds = this.#room === undefined ? 0 : this.#heardAt - this.#joined;
    this.#leave();
    this.#socket.terminate();
    this.#options.over(why, seconds);
  }

  #leave(): void {
    this.#isOver = true;
    clearInterval(this.#clock);
    this.#room?.over();
  }
}
