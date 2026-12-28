import { expect, test } from 'vitest';

import { SettingError } from './setting-error.ts';
import { trustProxy } from './trust-proxy.ts';

test.each([
  [undefined, false],
  ['', false],
  ['0', false],
  ['1', true],
  [' ', false],
  [' 1 ', true],
])('%j means %j', (set, trusts) => {
  expect(trustProxy({ FLUX3_TRUST_PROXY: set })).toBe(trusts);
});

test.each(['true', 'yes', '2'])('refuses %j', (set) => {
  expect(() => trustProxy({ FLUX3_TRUST_PROXY: set })).toThrow(SettingError);
});
