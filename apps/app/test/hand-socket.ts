// The browser's end of a connection to the relay of `hand-relay.ts`. Not a test itself.
import type { BoxEnd, Bytes } from './box-end.ts';
import type { HandRelay } from './hand-relay.ts';

const bytesOf = (data: ArrayBuffer | Bytes): Bytes => new Uint8Array(data).slice();

export class HandSocket extends EventTarget {
  binaryType = 'blob';
  readonly url: string;
  readonly texts: string[] = [];
  isClosed = false;
  end: BoxEnd | undefined;
  readonly #relay: HandRelay;

  constructor(relay: HandRelay, url: string) {
    super();
    this.#relay = relay;
    this.url = url;
    queueMicrotask(() => {
      if (relay.isReachable) this.dispatchEvent(new Event('open'));
      else this.drop();
    });
  }

  send(data: string | Bytes): void {
    if (this.isClosed) return;
    if (typeof data === 'string') {
      this.texts.push(data);
      this.#relay.join(this);
    } else {
      this.#relay.toBox(bytesOf(data), (carried) => void this.end?.data(carried));
    }
  }

  close(): void {
    this.drop();
  }

  say(message: unknown): void {
    this.#hear(typeof message === 'string' ? message : JSON.stringify(message));
  }

  data(data: Bytes): void {
    this.#hear(data.slice().buffer);
  }

  // The connection ends, whoever ends it.
  drop(): void {
    if (this.isClosed) return;
    this.isClosed = true;
    if (this.end !== undefined) this.end.isOver = true;
    this.dispatchEvent(new Event('close'));
  }

  #hear(data: unknown): void {
    if (this.isClosed) return;
    // As in a browser: what is not asked for as an `ArrayBuffer` comes as something else.
    const isRight = typeof data === 'string' || this.binaryType === 'arraybuffer';
    this.dispatchEvent(new MessageEvent('message', { data: isRight ? data : {} }));
  }
}
