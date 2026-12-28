import type { WebSocket } from 'ws';

import { frameCost } from './frame-cost.ts';
import type { Sending } from './peer.ts';

interface Item {
  data: string | Uint8Array;
  // How much of it has been handed over.
  at: number;
  sending: Sending;
  next: Item | undefined;
}

const pieceBytes = 65_536;
// In the hands of `ws` at one time: one piece, or some dozens of small messages.
const flyingCost = frameCost(pieceBytes);

const callAll = (items: readonly Item[]): void => {
  for (const { sending } of items) sending.gone?.();
};

// What waits to be sent on one connection. `ws` would take everything at once, and then nobody can
// see whether any of it leaves, or take it back. So it gets a little at a time, a long message in
// pieces, which the other side's WebSocket puts together again.
export class Outbox {
  readonly #socket: WebSocket;
  readonly #onLeft: () => void;
  // A list and not an array: it can hold tens of thousands, and is taken from at the front.
  #first: Item | undefined;
  #last: Item | undefined;
  // Wholly handed over, and not gone yet.
  readonly #flying = new Set<Item>();
  #cost = 0;
  #isClosed = false;

  // `onLeft` is called when something has left that had to wait for the other side to read. What
  // the system takes at once says nothing: it does so for a while after the other side has died.
  constructor(socket: WebSocket, onLeft: () => void) {
    this.#socket = socket;
    this.#onLeft = onLeft;
  }

  // Whether something has not been handed over yet, so that the other side is slow.
  get isHolding(): boolean {
    return this.#first !== undefined;
  }

  get isWaiting(): boolean {
    return this.isHolding || this.#cost > 0;
  }

  send(data: string | Uint8Array, sending: Sending = {}): void {
    if (this.#isClosed) {
      sending.gone?.();
      return;
    }
    const item: Item = { data, at: 0, sending, next: undefined };
    if (this.#last === undefined) this.#first = item;
    else this.#last.next = item;
    this.#last = item;
    this.#handOver();
  }

  // Takes back all data of one sender, except what has started.
  forget(from: object): void {
    const forgotten: Item[] = [];
    let kept: Item | undefined;
    for (let item = this.#first; item !== undefined; item = item.next) {
      if (item.sending.from === from && item.at === 0) {
        forgotten.push(item);
        if (kept === undefined) this.#first = item.next;
        else kept.next = item.next;
      } else {
        kept = item;
      }
    }
    this.#last = kept;
    callAll(forgotten);
  }

  // Nothing more is sent. All that waits is forgotten.
  close(): void {
    if (this.#isClosed) return;
    this.#isClosed = true;
    const forgotten = [...this.#flying];
    for (let item = this.#first; item !== undefined; item = item.next) forgotten.push(item);
    this.#flying.clear();
    this.#first = undefined;
    this.#last = undefined;
    this.#cost = 0;
    callAll(forgotten);
  }

  #handOver(): void {
    while (this.#first !== undefined) {
      const item = this.#first;
      const size = Math.min(item.data.length - item.at, pieceBytes);
      const cost = frameCost(size);
      if (this.#cost + cost > flyingCost) return;
      this.#cost += cost;
      const isStart = item.at === 0;
      this.#sendPiece(item, size, cost);
      // Whoever hears this may close us, or forget others. Nothing is half done here.
      if (isStart) item.sending.started?.();
    }
  }

  #sendPiece(item: Item, size: number, cost: number): void {
    // Text is only our own short messages.
    const { data, at } = item;
    const isText = typeof data === 'string';
    const piece = typeof data === 'string' ? data : data.subarray(at, at + size);
    item.at += size;
    const fin = isText || item.at === data.length;
    if (fin) {
      this.#first = item.next;
      if (this.#first === undefined) this.#last = undefined;
      this.#flying.add(item);
    }
    let hadToWait = false;
    this.#socket.send(piece, { binary: !isText, fin }, (error) => {
      if (hadToWait && !(error instanceof Error)) this.#onLeft();
      this.#onSent(item, { cost, fin, failed: error instanceof Error });
    });
    hadToWait = this.#socket.bufferedAmount > 0;
  }

  // `ws` reports an error for all it still has when the connection breaks.
  #onSent(
    item: Item,
    { cost, fin, failed }: { cost: number; fin: boolean; failed: boolean },
  ): void {
    if (this.#isClosed) return;
    if (failed) {
      this.close();
      return;
    }
    this.#cost -= cost;
    if (fin) {
      this.#flying.delete(item);
      item.sending.gone?.();
    }
    this.#handOver();
  }
}
