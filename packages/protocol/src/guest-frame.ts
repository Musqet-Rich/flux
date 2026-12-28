import { limits } from './limits.ts';

// A sealed frame between the relay and a host: the number of the guest it is from or for, as four
// bytes with the highest first, then the frame as the guest sends or gets it
// (2-messages-versions, 2.2). Guests see only the sealed frame.

export interface GuestFrame {
  guest: number;
  sealed: Uint8Array<ArrayBuffer>;
}

const numberLength = 4;

const write = ({ guest, sealed }: GuestFrame): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(numberLength + sealed.length);
  new DataView(out.buffer).setUint32(0, guest);
  out.set(sealed, numberLength);
  return out;
};

// Nothing if it is too short to hold a frame or longer than a frame may be. `sealed` is a view
// into `data`, not a copy.
const read = (data: Uint8Array<ArrayBuffer>): GuestFrame | undefined => {
  if (data.length <= numberLength || data.length > numberLength + limits.frame) return undefined;
  const guest = new DataView(data.buffer, data.byteOffset, numberLength).getUint32(0);
  return { guest, sealed: data.subarray(numberLength) };
};

export const guestFrame: { write: typeof write; read: typeof read } = { write, read };
