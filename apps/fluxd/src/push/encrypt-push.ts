import type { ECDH } from 'node:crypto';
import { createCipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';

import { PushError } from './push-error.ts';

// The body of a Web Push message (RFC 8291, with the coding `aes128gcm` of RFC 8188): one record,
// that only the browser with these keys can open.

export interface BrowserKeys {
  // As the browser gives them, in base64url: its public key and a secret.
  p256dh: string;
  auth: string;
}

export interface EncryptOptions extends BrowserKeys {
  text: Uint8Array;
  // The text is filled up to so many bytes, so that the size of the body says nothing.
  size?: number;
  // Made afresh for each message, unless a test plays the example of the RFC.
  sender?: ECDH;
  salt?: Uint8Array;
}

const recordSize = 4096;
// The sign for the end of the text in the last record. Zeros after it are the filling.
const end = 2;

const derive = (
  secret: Uint8Array,
  salt: Uint8Array,
  info: string | Uint8Array,
  length: number,
): Uint8Array => new Uint8Array(hkdfSync('sha256', secret, salt, info, length));

const freshSender = (): ECDH => {
  const pair = createECDH('prime256v1');
  pair.generateKeys();
  return pair;
};

const sharedSecret = (sender: ECDH, theirs: Uint8Array): Uint8Array => {
  try {
    return sender.computeSecret(theirs);
  } catch {
    // It is no point on the curve.
    throw new PushError('bad_keys');
  }
};

export const encryptPush = ({
  p256dh,
  auth,
  text,
  size = text.length,
  sender = freshSender(),
  salt = randomBytes(16),
}: EncryptOptions): Buffer => {
  const theirs = Buffer.from(p256dh, 'base64url');
  const secret = Buffer.from(auth, 'base64url');
  if (theirs.length !== 65 || secret.length !== 16) throw new PushError('bad_keys');
  if (text.length > size || size + 1 + 16 > recordSize) throw new PushError('too_long');
  const ours = sender.getPublicKey();
  const about = Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]);
  const both = derive(sharedSecret(sender, theirs), secret, about, 32);
  const key = derive(both, salt, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = derive(both, salt, 'Content-Encoding: nonce\0', 12);
  const record = Buffer.alloc(size + 1);
  record.set(text);
  record[text.length] = end;
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const head = Buffer.alloc(5);
  head.writeUInt32BE(recordSize);
  head[4] = ours.length;
  return Buffer.concat([
    salt,
    head,
    ours,
    cipher.update(record),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
};
