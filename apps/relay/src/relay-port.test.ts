import { expect, test } from 'vitest';

import { relayPort } from './relay-port.ts';
import { V2PortError } from './v2-port-error.ts';

test.each([undefined, '', ' '])('is 8797 when the variable is %j', (set) => {
  expect(relayPort({ FLUX3_RELAY_PORT: set })).toBe(8797);
});

test('is what the variable says, 0 included', () => {
  expect(relayPort({ FLUX3_RELAY_PORT: '9000' })).toBe(9000);
  expect(relayPort({ FLUX3_RELAY_PORT: '0' })).toBe(0);
});

test.each(['8787', ' 8787 ', '08787'])("refuses V2's port, written as %j", (set) => {
  expect(() => relayPort({ FLUX3_RELAY_PORT: set })).toThrow(V2PortError);
});
