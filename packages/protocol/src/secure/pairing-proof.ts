import { ids } from '../ids.ts';
import { base64url } from './base64url.ts';
import { concat } from './concat.ts';
import { SecureError } from './secure-error.ts';

// How a new member shows that it has the link (3-security, 3.1), frozen at 3.0:
//
//   proof = HMAC-SHA-256(secret, permanent key of the new member, permanent key of the box)
//
// It is sent inside the channel. A right one lets nobody in: the operator still compares the six
// digits of that same connection (`handshake`) and approves.

export interface OpenPairing {
  // For the link.
  secret: string;
  // Whether this proof comes from someone with the link. `key` is the permanent key of the
  // connection that the proof came in on. It says yes to one proof only, and nothing after three
  // wrong ones or ten minutes.
  check: (key: string, proof: string) => Promise<boolean>;
}

const secretLength = 16;
const mostTries = 3;
const lasts = 10 * 60_000;

const hmacKey = (secret: string, use: 'sign' | 'verify'): Promise<CryptoKey> =>
  crypto.subtle.importKey(
    'raw',
    base64url.decode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [use],
  );

const message = (member: string, box: string): Uint8Array<ArrayBuffer> =>
  concat(base64url.decode(member), base64url.decode(box));

// The new member's side. `box` and `secret` are from the link.
const make = async (own: string, box: string, secret: string): Promise<string> => {
  if (!ids.isKey(own) || !ids.isKey(box) || !ids.isSecret(secret)) throw new SecureError('bad_key');
  const key = await hmacKey(secret, 'sign');
  return base64url.encode(new Uint8Array(await crypto.subtle.sign('HMAC', key, message(own, box))));
};

// The box's side: a new secret, for one new member. `now` gives milliseconds.
const open = (box: string, now: () => number = Date.now): OpenPairing => {
  const secret = base64url.encode(crypto.getRandomValues(new Uint8Array(secretLength)));
  const start = now();
  let tries = 0;
  let used = false;
  // A clock that was put back ends it too, or the link could last longer than it says.
  const isOver = (): boolean => {
    const age = now() - start;
    return tries >= mostTries || age < 0 || age >= lasts;
  };
  return {
    secret,
    check: async (member, proof) => {
      if (isOver()) return false;
      // Counted before the check, so that many at once are no more than three either.
      tries += 1;
      if (!ids.isKey(member) || !ids.isKey(proof)) return false;
      const key = await hmacKey(secret, 'verify');
      // `verify` compares in constant time.
      const right = await crypto.subtle.verify(
        'HMAC',
        key,
        base64url.decode(proof),
        message(member, box),
      );
      // Only the first right one counts, also when two are looked at side by side.
      if (!right || used) return false;
      used = true;
      return true;
    },
  };
};

export const pairingProof: { make: typeof make; open: typeof open } = { make, open };
