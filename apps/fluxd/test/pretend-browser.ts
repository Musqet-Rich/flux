import type { PushNotice } from '@flux/protocol';
import { pushNotice } from '@flux/protocol';
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';

import type { BrowserKeys } from '../src/push/encrypt-push.ts';

export interface PretendBrowser extends BrowserKeys {
  // What it finds in a body, without the filling.
  open: (body: Uint8Array) => string;
  // The same as the service worker reads it.
  read: (body: Uint8Array) => PushNotice;
}

const derive = (secret: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Buffer =>
  Buffer.from(hkdfSync('sha256', secret, salt, info, length));

// A browser that signed up for notifications, as the RFCs 8291 and 8188 have it open them. Written
// from the side of the browser, so that it shares nothing with what makes the bodies.
export const pretendBrowser = (): PretendBrowser => {
  const pair = createECDH('prime256v1');
  const ours = pair.generateKeys();
  const auth = randomBytes(16);
  const open = (sealed: Uint8Array): string => {
    const body = Buffer.from(sealed);
    const [salt, length] = [body.subarray(0, 16), body.readUInt8(20)];
    const theirs = body.subarray(21, 21 + length);
    const record = body.subarray(21 + length);
    if (record.length > body.readUInt32BE(16)) throw new TypeError('more than one record');
    const about = Buffer.concat([Buffer.from('WebPush: info\0'), ours, theirs]);
    const both = derive(pair.computeSecret(theirs), auth, about, 32);
    const key = derive(both, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
    const nonce = derive(both, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
    const cipher = createDecipheriv('aes-128-gcm', key, nonce);
    cipher.setAuthTag(record.subarray(-16));
    const text = Buffer.concat([cipher.update(record.subarray(0, -16)), cipher.final()]);
    const end = text.findLastIndex((byte) => byte !== 0);
    if (text[end] !== 2) throw new TypeError('it is not the last record');
    return text.subarray(0, end).toString();
  };
  return {
    p256dh: ours.toString('base64url'),
    auth: auth.toString('base64url'),
    open,
    read: (body) => {
      const value: unknown = JSON.parse(open(body));
      if (!pushNotice(value)) throw new TypeError('it is no notification');
      return value;
    },
  };
};
