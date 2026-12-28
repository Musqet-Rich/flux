import { ids } from '../ids.ts';
import { base64url } from './base64url.ts';
import { sha256 } from './sha256.ts';

// `commit` in the opening hello and `reveal` in `pair` (3-security, 3.1), frozen at 3.0:
//
//   commit = SHA-256(reveal), and reveal is 32 random bytes
//
// A value is for one connection. One that was shown would let the next box choose the digits.

const revealLength = 32;

const make = (): string => base64url.encode(crypto.getRandomValues(new Uint8Array(revealLength)));

const of = async (reveal: string): Promise<string> =>
  base64url.encode(await sha256(base64url.decode(reveal)));

// Whether this is what was committed to. Both are known to whoever asks, so `===` tells nothing.
const fits = async (commit: string, reveal: string): Promise<boolean> =>
  ids.isKey(reveal) && (await of(reveal)) === commit;

export const commitment: { make: typeof make; of: typeof of; fits: typeof fits } = {
  make,
  of,
  fits,
};
