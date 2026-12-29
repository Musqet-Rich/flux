// A relay inside the test, which may do anything with what it carries. It stands in for the
// browser's own WebSocket. Not a test itself.
import { roomPath } from '@flux/protocol';

import type { Bytes } from './box-end.ts';
import { HandSocket } from './hand-socket.ts';
import { Inbox } from './inbox.ts';
import type { ScriptedBox } from './scripted-box.ts';

// Passes on what it is given, or anything else, or nothing.
export type Carry = (data: Bytes, pass: (data: Bytes) => void) => void;

const honest: Carry = (data, pass) => {
  pass(data);
};

export class HandRelay {
  isReachable = true;
  // The rooms it lets nobody into, as when an address has called too often.
  readonly turnsAway = new Set<string>();
  // Answers a join. Without it nothing is ever said.
  answers = true;
  toBox: Carry = honest;
  toApp: Carry = honest;
  readonly sockets = new Inbox<HandSocket>();
  readonly #boxes: readonly ScriptedBox[];

  constructor(...boxes: ScriptedBox[]) {
    this.#boxes = boxes;
  }

  get socket(): HandSocket {
    const socket = this.sockets.all.at(-1);
    if (socket === undefined) throw new Error('nobody has connected');
    return socket;
  }

  // To put in place of `WebSocket`.
  readonly WebSocket: typeof HandSocket = new Proxy(HandSocket, {
    construct: (_, [url]: [string]) => {
      const socket = new HandSocket(this, url);
      this.sockets.put(socket);
      return socket;
    },
  });

  // The ids of the boxes that were called, in order.
  called(): (string | undefined)[] {
    return this.sockets.all.map(({ url }) => roomPath.read(new URL(url).pathname));
  }

  lets(url: string): boolean {
    return this.isReachable && !this.turnsAway.has(roomPath.read(new URL(url).pathname) ?? '');
  }

  join(socket: HandSocket): void {
    if (!this.answers) return;
    socket.say({ ok: true });
    const room = roomPath.read(new URL(socket.url).pathname);
    const box = this.#boxes.find(({ id }) => id === room);
    if (box?.isAwake !== true) {
      socket.say({ type: 'no_host' });
      return;
    }
    socket.end = box.called({
      send: (sealed) => {
        this.toApp(sealed, (carried) => {
          socket.data(carried);
        });
      },
      drop: () => {
        socket.drop();
      },
      leave: () => {
        socket.say({ type: 'host_left' });
      },
    });
  }
}
