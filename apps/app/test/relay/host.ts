// A box that hosts its room at the real relay, by its real key. Not a test itself.
import { guestFrame, hostProof, relayMessage, roomPath } from '@flux/protocol';

import type { BoxEnd, Bytes } from '../box-end.ts';
import type { ScriptedBox } from '../scripted-box.ts';

class Room {
  readonly joined: Promise<true>;
  readonly #joined: () => void;
  readonly #socket: WebSocket;
  readonly #box: ScriptedBox;
  readonly #guests = new Map<number, BoxEnd>();

  constructor(port: number, box: ScriptedBox) {
    const { promise, resolve } = Promise.withResolvers<true>();
    this.joined = promise;
    this.#joined = () => {
      resolve(true);
    };
    this.#box = box;
    this.#socket = new WebSocket(`ws://127.0.0.1:${port}${roomPath.of(box.id)}`);
    this.#socket.binaryType = 'arraybuffer';
    this.#socket.addEventListener('open', () => {
      this.#send({ v: 3, role: 'host', key: box.pair.publicKey });
    });
    this.#socket.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
      if (data instanceof ArrayBuffer) this.#data(new Uint8Array(data));
      else void this.#told(data);
    });
    this.#socket.addEventListener('close', () => {
      for (const guest of this.#guests.keys()) this.#left(guest);
    });
  }

  close(): void {
    this.#socket.close();
  }

  #send(message: object): void {
    this.#socket.send(JSON.stringify(message));
  }

  #data(data: Bytes): void {
    const frame = guestFrame.read(data);
    if (frame !== undefined) void this.#guests.get(frame.guest)?.data(frame.sealed);
  }

  async #told(text: unknown): Promise<void> {
    const reading = relayMessage.fromRelay(text);
    if (!reading.ok) return;
    const { value } = reading;
    if (value.type === 'prove') {
      this.#send({ proof: await hostProof.answer(this.#box.pair, value.key) });
    }
    if (value.type === 'joined') this.#joined();
    if (value.type === 'guest_left') this.#left(value.guest);
    if (value.type === 'guest_joined') this.#came(value.guest);
  }

  #came(guest: number): void {
    const end = this.#box.called({
      send: (sealed) => {
        this.#socket.send(guestFrame.write({ guest, sealed }));
      },
      drop: () => {
        this.#send({ type: 'drop', guest });
      },
      leave: () => {
        this.close();
      },
    });
    this.#guests.set(guest, end);
  }

  #left(guest: number): void {
    const end = this.#guests.get(guest);
    this.#guests.delete(guest);
    if (end !== undefined) end.isOver = true;
  }
}

// Once the box is there. Gives how to take it away.
export const host = async (port: number, box: ScriptedBox): Promise<() => void> => {
  const room = new Room(port, box);
  await room.joined;
  return () => {
    room.close();
  };
};
