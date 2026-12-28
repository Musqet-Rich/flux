import { ids } from '../ids.ts';
import { base64url } from './base64url.ts';
import { SecureError } from './secure-error.ts';

// A member's id is made from its permanent public key (3-security, 2.2): the first 22 characters of
// the base64url SHA-256. That is 132 bits, so nobody finds a second key for an id. A box's id is
// also the name of its room.

const idLength = 22;

const of = async (publicKey: string): Promise<string> => {
  if (!ids.isKey(publicKey)) throw new SecureError('bad_key');
  const hash = await crypto.subtle.digest('SHA-256', base64url.decode(publicKey));
  return base64url.encode(new Uint8Array(hash)).slice(0, idLength);
};

// Whether an id that somebody claims goes with a key. Both are public, so `===` tells nobody
// anything.
const fits = async (id: string, publicKey: string): Promise<boolean> =>
  ids.isKey(publicKey) && (await of(publicKey)) === id;

export const memberId: { of: typeof of; fits: typeof fits } = { of, fits };
