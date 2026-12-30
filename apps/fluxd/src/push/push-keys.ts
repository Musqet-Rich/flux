import type { PushKey } from '@flux/protocol';
import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';

// The pair that tells a push service who sends (VAPID, RFC 8292). In the log as base64url: the
// point as browsers take it, and the number.

const make = (): PushKey => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { x = '', y = '', d = '' } = privateKey.export({ format: 'jwk' });
  const point = [Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')];
  return { public: Buffer.concat(point).toString('base64url'), private: d };
};

// Whom a push service can turn to about these messages. It is the same for everybody, and says
// nothing of the person.
const contact = 'https://fluxagent.me';
const twelveHours = 12 * 60 * 60;

const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

// The header `Authorization` of a message to this address.
const authorization = (key: PushKey, endpoint: string, now: number): string => {
  const point = Buffer.from(key.public, 'base64url');
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: point.subarray(1, 33).toString('base64url'),
    y: point.subarray(33).toString('base64url'),
    d: key.private,
  };
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + twelveHours,
    sub: contact,
  };
  const said = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const signature = sign('sha256', Buffer.from(said), {
    key: createPrivateKey({ key: jwk, format: 'jwk' }),
    dsaEncoding: 'ieee-p1363',
  });
  return `vapid t=${said}.${signature.toString('base64url')}, k=${key.public}`;
};

export const pushKeys = { make, authorization };
