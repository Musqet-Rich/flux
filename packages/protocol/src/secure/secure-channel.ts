import { limits } from '../limits.ts';
import { compression } from './compression.ts';
import { mostFrames } from './most-frames.ts';
import type { SealedFrame } from './sealed-frame.ts';
import { sealedFrame } from './sealed-frame.ts';
import { SecureError } from './secure-error.ts';
import { utf8 } from './utf8.ts';

// The encrypted channel between two members, once the handshake has given the keys (3-security,
// 2.3). Messages are text, frames are bytes.
//
// Each frame has to carry exactly the next counter. So whoever carries the frames cannot leave one
// out, repeat one or move one without the next one failing. Any frame that fails closes the channel
// for good, both ways, and the two sides connect again with new keys.
//
// That a frame opened is also the first proof that the other side holds its key.

export interface ChannelKeys {
  send: CryptoKey;
  receive: CryptoKey;
}

export interface SecureChannel {
  // The frame to send. Frames come out in the order in which `seal` was called, and have to be sent
  // in that order. Rejects with `too_long` or `too_early` without closing the channel.
  seal: (message: string) => Promise<Uint8Array<ArrayBuffer>>;
  // The message in a frame. Frames go in as they arrive. Any error closes the channel, and the
  // connection has to be closed with it.
  open: (frame: Uint8Array<ArrayBuffer>) => Promise<string>;
  close: () => void;
}

// Below this, packing saves next to nothing.
const packAbove = 1024;

// Runs one task after another. One that fails does not hold up the next.
const inOrder = (): (<T>(task: () => Promise<T>) => Promise<T>) => {
  let last: Promise<unknown> = Promise.resolve();
  return (task) => {
    const next = last.then(task);
    last = next.catch(() => null);
    return next;
  };
};

const pack = async (
  message: string,
): Promise<{ deflated: boolean; body: Uint8Array<ArrayBuffer> }> => {
  const body = utf8.encode(message);
  if (body.length > limits.message) throw new SecureError('too_long');
  if (body.length <= packAbove) return { deflated: false, body };
  const packed = await compression.deflate(body);
  const smaller = packed.length < body.length;
  const chosen = smaller ? packed : body;
  if (chosen.length + sealedFrame.overhead > limits.frame) throw new SecureError('too_long');
  return { deflated: smaller, body: chosen };
};

const decrypt = async (
  key: CryptoKey,
  { counter, header, sealed }: SealedFrame,
): Promise<Uint8Array<ArrayBuffer>> => {
  const algorithm = { name: 'AES-GCM', iv: sealedFrame.nonce(counter), additionalData: header };
  try {
    return new Uint8Array(await crypto.subtle.decrypt(algorithm, key, sealed));
  } catch {
    throw new SecureError('not_genuine');
  }
};

// The counter can never start again: at the end the channel closes.
const notUsedUp = (counter: bigint, most: bigint): void => {
  if (counter >= most) throw new SecureError('used_up');
};

const sealer = (key: CryptoKey, most: bigint) => {
  let next = 0n;
  return async (
    deflated: boolean,
    body: Uint8Array<ArrayBuffer>,
  ): Promise<Uint8Array<ArrayBuffer>> => {
    const counter = next;
    notUsedUp(counter, most);
    // Before the encryption, so that not even a failed one leaves its counter to be used again.
    next += 1n;
    const header = sealedFrame.header(deflated, counter);
    const algorithm = { name: 'AES-GCM', iv: sealedFrame.nonce(counter), additionalData: header };
    const sealed = await crypto.subtle.encrypt(algorithm, key, body);
    return sealedFrame.write(header, new Uint8Array(sealed));
  };
};

const opener = (key: CryptoKey, most: bigint) => {
  let next = 0n;
  return async (data: Uint8Array<ArrayBuffer>): Promise<string> => {
    const frame = sealedFrame.read(data);
    if (frame === undefined) throw new SecureError('bad_frame');
    notUsedUp(next, most);
    if (frame.counter !== next) throw new SecureError('out_of_order');
    next += 1n;
    const body = await decrypt(key, frame);
    const text = utf8.decode(
      frame.deflated ? await compression.inflate(body, limits.message) : body,
    );
    if (text === undefined) throw new SecureError('bad_frame');
    return text;
  };
};

export interface ChannelOptions {
  keys: ChannelKeys;
  // Seal nothing before a frame of the other side has opened. For the box that was called: a hello
  // proves nothing, and what is sealed for someone who only plays a member can be read by whoever
  // steals that member's key later.
  waits: boolean;
  // For tests, which cannot seal four thousand million frames.
  most?: bigint;
}

export const secureChannel = ({ keys, waits, most }: ChannelOptions): SecureChannel => {
  const sealing = inOrder();
  const opening = inOrder();
  const encrypt = sealer(keys.send, most ?? mostFrames);
  const read = opener(keys.receive, most ?? mostFrames);
  let closed = false;
  let heard = false;
  const stillOpen = (): void => {
    if (closed) throw new SecureError('closed');
  };
  const close = (): void => {
    closed = true;
  };
  const orClose = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } catch (error) {
      close();
      throw error;
    }
  };

  return {
    seal: (message) =>
      sealing(async () => {
        if (waits && !heard) throw new SecureError(closed ? 'closed' : 'too_early');
        const { deflated, body } = await pack(message);
        stillOpen();
        // A frame that failed here would be missing at the other side.
        return orClose(encrypt(deflated, body));
      }),
    open: (data) =>
      opening(async () => {
        stillOpen();
        const message = await orClose(read(data));
        stillOpen();
        heard = true;
        return message;
      }),
    close,
  };
};
