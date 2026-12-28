import type { DoorMessage } from '../door-message.ts';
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

export interface Newcomer {
  // From the link.
  secret: string;
  name?: string;
  as?: 'app' | 'box';
}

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

// The `pair` message of the new member. `reveal` is that of its connection (`commitment`).
const write = async (
  { secret, name, as }: Newcomer,
  { own, box, reveal }: { own: string; box: string; reveal: string },
): Promise<string> => {
  const proof = await make(own, box, secret);
  return JSON.stringify({ type: 'pair', name, proof, reveal, as } satisfies DoorMessage);
};

// The box's side: whether the proof was made with this secret, for these two keys.
const fits = async (
  proof: string,
  { secret, member, box }: { secret: string; member: string; box: string },
): Promise<boolean> => {
  if (!ids.isKey(member) || !ids.isKey(proof)) return false;
  const key = await hmacKey(secret, 'verify');
  // `verify` compares in constant time.
  return crypto.subtle.verify('HMAC', key, base64url.decode(proof), message(member, box));
};

export const pairingProof: { make: typeof make; write: typeof write; fits: typeof fits } = {
  make,
  write,
  fits,
};
