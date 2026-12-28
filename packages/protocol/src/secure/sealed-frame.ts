import { limits } from '../limits.ts';
import { concat } from './concat.ts';

// The layout of a sealed frame, frozen at 3.0:
//
//   byte 0        1: the message as it is. 2: the message in raw deflate
//   bytes 1 to 8  the counter, highest byte first. The first frame each way is 0
//   from byte 9   AES-256-GCM: the encrypted message, then its tag of 16 bytes
//
// Bytes 0 to 8 are the additional data of the encryption, so they cannot be changed either. The
// nonce is four zero bytes and the counter.

export interface SealedFrame {
  deflated: boolean;
  counter: bigint;
  // Bytes 0 to 8, as sent.
  header: Uint8Array<ArrayBuffer>;
  sealed: Uint8Array<ArrayBuffer>;
}

const headerLength = 9;
const tagLength = 16;
// What a frame is longer than the message in it.
const overhead: number = headerLength + tagLength;

const plain = 1;
const deflate = 2;

const header = (deflated: boolean, counter: bigint): Uint8Array<ArrayBuffer> => {
  const view = new DataView(new ArrayBuffer(headerLength));
  view.setUint8(0, deflated ? deflate : plain);
  view.setBigUint64(1, counter);
  return new Uint8Array(view.buffer);
};

const nonce = (counter: bigint): Uint8Array<ArrayBuffer> => {
  const view = new DataView(new ArrayBuffer(12));
  view.setBigUint64(4, counter);
  return new Uint8Array(view.buffer);
};

const write = (
  head: Uint8Array<ArrayBuffer>,
  sealed: Uint8Array<ArrayBuffer>,
): Uint8Array<ArrayBuffer> => concat(head, sealed);

// Nothing if it cannot be one. Whether it is genuine shows only when it is opened.
const read = (data: Uint8Array<ArrayBuffer>): SealedFrame | undefined => {
  if (data.length < overhead || data.length > limits.frame) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, headerLength);
  const kind = view.getUint8(0);
  if (kind !== plain && kind !== deflate) return undefined;
  return {
    deflated: kind === deflate,
    counter: view.getBigUint64(1),
    header: data.subarray(0, headerLength),
    sealed: data.subarray(headerLength),
  };
};

export const sealedFrame: {
  overhead: number;
  header: typeof header;
  nonce: typeof nonce;
  write: typeof write;
  read: typeof read;
} = { overhead, header, nonce, write, read };
