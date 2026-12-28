import { base64url } from './base64url.ts';
import { concat } from './concat.ts';
import { hkdf } from './hkdf.ts';
import { keyAgreement } from './key-agreement.ts';
import type { KeyPair } from './key-pair.ts';
import type { ChannelKeys } from './secure-channel.ts';
import { utf8 } from './utf8.ts';

// What both ends work out from the handshake (3-security, 2.3), frozen at 3.0:
//
//   secret  X25519(one-time, one-time), then X25519(permanent, permanent)
//   salt    nonce of the caller, then nonce of the box
//   seen    permanent key of the box, SHA-256(opening hello), SHA-256(answering hello)
//   keys    HKDF-SHA-256(secret, salt, "flux-v3", seen), 64 bytes: the AES-256 key for frames from
//           the caller, then the one for frames from the box
//   digits  HKDF-SHA-256(secret, salt, "flux-v3 digits", seen), 8 bytes, highest first, modulo
//           1,000,000, as six digits
//
// The one-time keys keep old recordings closed if a permanent key leaks. The permanent ones prove
// who is there. The hellos are hashed as the bytes that were sent and received, so a change to
// either gives the two ends different keys, and the first frame does not open.

export interface HandshakeInput {
  side: 'caller' | 'box';
  own: KeyPair;
  once: KeyPair;
  // The public keys of the other side.
  other: string;
  otherOnce: string;
  callerNonce: string;
  boxNonce: string;
  // The exact bytes of the two hellos.
  opening: Uint8Array<ArrayBuffer>;
  answering: Uint8Array<ArrayBuffer>;
}

export interface HandshakeSecrets {
  keys: ChannelKeys;
  // What both screens show while a new member is let in. They come from the secret, so whoever
  // carries the messages does not know them, and nobody can look for keys that give the same ones.
  // They belong to this one connection. Never send them outside a channel or write them to a log.
  digits: string;
}

const keyLength = 32;

const sha256 = async (data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', data));

const aes = (key: Uint8Array<ArrayBuffer>, use: 'encrypt' | 'decrypt'): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', key, 'AES-GCM', false, [use]);

const sixDigits = (data: Uint8Array<ArrayBuffer>): string =>
  String(new DataView(data.buffer).getBigUint64(0) % 1_000_000n).padStart(6, '0');

// Throws a `SecureError` if a key of the other side cannot be used.
export const handshakeSecrets = async (input: HandshakeInput): Promise<HandshakeSecrets> => {
  const { side, own, once, other, otherOnce, callerNonce, boxNonce } = input;
  const secret = concat(
    await keyAgreement(once.privateKey, otherOnce),
    await keyAgreement(own.privateKey, other),
  );
  const salt = concat(base64url.decode(callerNonce), base64url.decode(boxNonce));
  const seen = concat(
    base64url.decode(side === 'box' ? own.publicKey : other),
    await sha256(input.opening),
    await sha256(input.answering),
  );
  const make = (label: string, length: number): Promise<Uint8Array<ArrayBuffer>> =>
    hkdf({ secret, salt, info: concat(utf8.encode(label), seen), length });

  const both = await make('flux-v3', 2 * keyLength);
  const fromCaller = both.slice(0, keyLength);
  const fromBox = both.slice(keyLength);
  const [send, receive] = side === 'caller' ? [fromCaller, fromBox] : [fromBox, fromCaller];
  return {
    keys: { send: await aes(send, 'encrypt'), receive: await aes(receive, 'decrypt') },
    digits: sixDigits(await make('flux-v3 digits', 8)),
  };
};
