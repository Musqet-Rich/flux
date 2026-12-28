import { expect, test } from 'vitest';

import { base64url } from './base64url.ts';
import { sha256 } from './sha256.ts';
import { utf8 } from './utf8.ts';

// The first example of FIPS 180-4.
test('the hash of "abc"', async () => {
  const hash = await sha256(utf8.encode('abc'));
  expect(base64url.encode(hash)).toBe('ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0'); // secrets-allow
});
