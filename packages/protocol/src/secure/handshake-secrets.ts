import { base64url } from './base64url.ts';
import { concat } from './concat.ts';
import { hkdf } from './hkdf.ts';
import { keyAgreement } from './key-agreement.ts';
import type { KeyPair } from './key-pair.ts';
import type { ChannelKeys } from './secure-channel.ts';
import { SecureError } from './secure-error.ts';
import { sha256 } from './sha256.ts';
import { utf8 } from './utf8.ts';

// What both ends work out from the handshake (3-security, 2.3), frozen at 3.0:
//
//   secret  X25519(one-time, one-time), then X25519(permanent, permanent)
//   salt    nonce of the caller, then nonce of the box
//   seen    permanent key of the box, SHA-256(opening hello), SHA-256(answering hello)
//   keys    HKDF-SHA-256(secret, salt, "flux-v3", seen), 64 bytes: the AES-256 key for frames from
//           the caller, then the one for frames from the box
//   digits  HKDF-SHA-256(secret then reveal, salt, "flux-v3 digits", seen), 8 bytes, highest first,
//           modulo 1,000,000, as six digits
//
// The one-time keys keep old recordings closed if a permanent key leaks. The permanent ones prove
// who is there. The hellos are hashed as the bytes that were sent and received, so a change to
// either gives the two ends different keys, and the first frame does not open.
//
// `reveal` is 32 random bytes of the caller, and the opening hello has their SHA-256. So the caller
// is bound to them before it sees the answer, and the box has to answer before it knows them. Without
// them, whoever answers could try nonces until the digits are the ones it wants.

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
  digits: (reveal: string) => Promise<string>;
}

const keyLength = 32;

const aes = (key: Uint8Array<ArrayBuffer>, use: 'encrypt' | 'decrypt'): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', key, 'AES-GCM', false, [use]);

const sixDigits = (data: Uint8Array<ArrayBuffer>): string =>
  String(new DataView(data.buffer).getBigUint64(0) % 1_000_000n).padStart(6, '0');

// Nothing if the other side sent a key that cannot be used. Anything else is a fault of ours.
const agree = async (input: HandshakeInput): Promise<Uint8Array<ArrayBuffer> | undefined> => {
  try {
    return concat(
      await keyAgreement(input.once.privateKey, input.otherOnce),
      await keyAgreement(input.own.privateKey, input.other),
    );
  } catch (error) {
    if (error instanceof SecureError) return undefined;
    throw error;
  }
};

// Nothing if the other side sent a key that cannot be used.
export const handshakeSecrets = async (
  input: HandshakeInput,
): Promise<HandshakeSecrets | undefined> => {
  const { side, own, other, callerNonce, boxNonce } = input;
  const secret = await agree(input);
  if (secret === undefined) return undefined;
  const salt = concat(base64url.decode(callerNonce), base64url.decode(boxNonce));
  const seen = concat(
    base64url.decode(side === 'box' ? own.publicKey : other),
    await sha256(input.opening),
    await sha256(input.answering),
  );
  const both = await hkdf({
    secret,
    salt,
    info: concat(utf8.encode('flux-v3'), seen),
    length: 2 * keyLength,
  });
  const fromCaller = both.slice(0, keyLength);
  const fromBox = both.slice(keyLength);
  const [send, receive] = side === 'caller' ? [fromCaller, fromBox] : [fromBox, fromCaller];
  return {
    keys: { send: await aes(send, 'encrypt'), receive: await aes(receive, 'decrypt') },
    digits: async (reveal) =>
      sixDigits(
        await hkdf({
          secret: concat(secret, base64url.decode(reveal)),
          salt,
          info: concat(utf8.encode('flux-v3 digits'), seen),
          length: 8,
        }),
      ),
  };
};
