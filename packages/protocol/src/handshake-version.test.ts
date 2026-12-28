import { expect, test } from 'vitest';

import { handshakeVersion } from './handshake-version.ts';

test('is 3, so a V2 handshake is never taken for ours', () => {
  expect(handshakeVersion).toBe(3);
});
