import { ids } from '../ids.ts';
import { base64url } from './base64url.ts';
import { keyAgreement } from './key-agreement.ts';
import type { KeyPair } from './key-pair.ts';
import { keyPair } from './key-pair.ts';
import { memberId } from './member-id.ts';
import { SecureError } from './secure-error.ts';

// How a host shows the relay that a room is its own (2-messages-versions, 2.2), frozen at 3.0:
//
//   secret = X25519(host's permanent key, the relay's one-time key)
//   proof  = HMAC-SHA-256(secret, name of the room as ASCII), all 32 bytes
//
// It fits one question only, since the relay makes a new key for each.

// What the relay keeps of a host that has asked to join and not yet shown its key.
export interface HostQuestion {
  // For the `prove` message.
  prove: string;
  // Whether this is the host's answer. Only the first call can say yes.
  check: (proof: string) => Promise<boolean>;
}

const hmacKey = async (
  privateKey: CryptoKey,
  publicKey: string,
  use: 'sign' | 'verify',
): Promise<CryptoKey | undefined> => {
  try {
    const secret = await keyAgreement(privateKey, publicKey);
    return await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, [
      use,
    ]);
  } catch (error) {
    // The other side sent a key that cannot be used. Anything else is a fault of ours.
    if (error instanceof SecureError) return undefined;
    throw error;
  }
};

const ascii = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

// The relay's side. Nothing if the key is not the one the room is named after, or cannot be used.
const ask = async (room: string, hostKey: string): Promise<HostQuestion | undefined> => {
  if (!(await memberId.fits(room, hostKey))) return undefined;
  const once = await keyPair.make();
  const key = await hmacKey(once.privateKey, hostKey, 'verify');
  if (key === undefined) return undefined;
  let asked = false;
  return {
    prove: once.publicKey,
    check: async (proof) => {
      if (asked) return false;
      asked = true;
      if (!ids.isKey(proof)) return false;
      // `verify` compares in constant time.
      return crypto.subtle.verify('HMAC', key, base64url.decode(proof), ascii(room));
    },
  };
};

// The host's side: the `proof` for the relay's `prove`. Nothing if that is no usable key.
const answer = async (own: KeyPair, prove: string): Promise<string | undefined> => {
  const key = await hmacKey(own.privateKey, prove, 'sign');
  if (key === undefined) return undefined;
  const room = await memberId.of(own.publicKey);
  return base64url.encode(new Uint8Array(await crypto.subtle.sign('HMAC', key, ascii(room))));
};

export const hostProof: { ask: typeof ask; answer: typeof answer } = { ask, answer };
