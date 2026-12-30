import { createPublicKey, verify } from 'node:crypto';
import { expect, test } from 'vitest';

import { pushKeys } from './push-keys.ts';

const read = (part: string): unknown => JSON.parse(Buffer.from(part, 'base64url').toString());

// As a push service checks it (RFC 8292, sections 2 and 3).
const check = (header: string): { claims: unknown; head: unknown; isSigned: boolean } => {
  const [, token = '', key = ''] = /^vapid t=([\w.-]+), k=([\w-]+)$/u.exec(header) ?? [];
  const [head = '', claims = '', signature = ''] = token.split('.');
  const point = Buffer.from(key, 'base64url');
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: point.subarray(1, 33).toString('base64url'),
    y: point.subarray(33).toString('base64url'),
  };
  const isSigned = verify(
    'sha256',
    Buffer.from(`${head}.${claims}`),
    { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature, 'base64url'),
  );
  return { head: read(head), claims: read(claims), isSigned };
};

// RFC 8292, section 2.4. A key of a published standard, no secret.
const example = [
  'vapid t=eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9.eyJhdWQiOiJodHRwczovL3', // secrets-allow
  'B1c2guZXhhbXBsZS5uZXQiLCJleHAiOjE0NTM1MjM3NjgsInN1YiI6Im1ha', // secrets-allow
  'Wx0bzpwdXNoQGV4YW1wbGUuY29tIn0.i3CYb7t4xfxCDquptFOepC9GAu_H', // secrets-allow
  'LGkMlMuCGSK2rpiUfnK9ojFwDXb1JrErtmysazNjjvW2L9OkSSHzvoD1oA, ', // secrets-allow
  'k=BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dR', // secrets-allow
  'uU_RCPCfA5aq9ojSwk5Y2EmClBPs', // secrets-allow
].join('');

test('a header passes the check that the example of RFC 8292 passes', () => {
  expect(check(example)).toMatchObject({ isSigned: true, head: { alg: 'ES256' } });
  const now = Date.UTC(2026, 0, 1);
  const key = pushKeys.make();
  const header = pushKeys.authorization(key, 'https://push.example.net/p/some?more', now);
  expect(check(header)).toEqual({
    isSigned: true,
    head: { typ: 'JWT', alg: 'ES256' },
    claims: {
      aud: 'https://push.example.net',
      // No more than a day, which is the most that a service takes.
      exp: now / 1000 + 12 * 60 * 60,
      sub: 'https://fluxagent.me',
    },
  });
  expect(header).not.toContain(key.private);
});

test('a key is a point as browsers take it, and never the same', () => {
  const [one, two] = [pushKeys.make(), pushKeys.make()];
  const point = Buffer.from(one.public, 'base64url');
  expect([point.length, point[0]]).toEqual([65, 4]);
  expect(Buffer.from(one.private, 'base64url')).toHaveLength(32);
  expect(two.public).not.toBe(one.public);
});
