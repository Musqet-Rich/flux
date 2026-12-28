import { expect, test } from 'vitest';

import { protocolVersion } from './protocol-version.ts';

test('is 3, so a V2 relay or box refuses it instead of misreading it', () => {
  expect(protocolVersion).toBe(3);
});
