import { pairingLink } from '@flux/protocol';

// The longest address that `box.info` can hold.
const longest = 2048;

// The address of a relay as a link has it: scheme, host and port. Nothing if it is none. A key and
// a secret of zeros, only to ask whether a link may name it. An address in another script gets
// longer than it was given.
export const relayAddress = (given: string): string | undefined => {
  const key = 'A'.repeat(43);
  const relay = given.replace(/\/$/u, '');
  const read = pairingLink.read(pairingLink.write({ relay, key, secret: 'A'.repeat(22) }))?.relay;
  return read === undefined || read.length > longest ? undefined : read;
};
