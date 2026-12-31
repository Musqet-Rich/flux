import type { Bytes } from './v2-protocol.ts';

export interface V2Line {
  readonly next: () => Promise<Bytes | string>;
  // The next bytes of the box, past all words of the relay.
  readonly bytes: () => Promise<Bytes>;
  // Until the relay says this.
  readonly until: (words: string) => Promise<void>;
}

// What comes, in turn: words of the relay, and bytes of the box.
export const v2Line = (socket: WebSocket): V2Line => {
  const all = new Array<Bytes | string>();
  let changed = Promise.withResolvers<void>();
  const change = (): void => {
    changed.resolve();
    changed = Promise.withResolvers();
  };
  socket.binaryType = 'arraybuffer';
  socket.addEventListener('message', ({ data }) => {
    all.push(typeof data === 'string' ? data : new Uint8Array(data as ArrayBuffer));
    change();
  });
  socket.addEventListener('close', change);
  const next = async (): Promise<Bytes | string> => {
    const one = all.shift();
    if (one !== undefined) return one;
    if (socket.readyState === WebSocket.CLOSED) throw new TypeError('the relay of V2 hung up');
    await changed.promise;
    return next();
  };
  const bytes = async (): Promise<Bytes> => {
    const one = await next();
    return typeof one === 'string' ? bytes() : one;
  };
  const until = async (words: string): Promise<void> => {
    if ((await next()) !== words) await until(words);
  };
  return { next, bytes, until };
};
