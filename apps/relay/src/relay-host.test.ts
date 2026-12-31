import { expect, test } from 'vitest';

import { relayHost } from './relay-host.ts';
import { SettingError } from './setting-error.ts';

test.each([undefined, '', ' '])('is this machine only when the variable is %j', (set) => {
  expect(relayHost({ FLUX3_RELAY_HOST: set })).toBe('127.0.0.1');
});

test.each(['0.0.0.0', '::', '192.0.2.1', ' ::1 '])('is what the variable says, %j', (set) => {
  expect(relayHost({ FLUX3_RELAY_HOST: set })).toBe(set.trim());
});

test.each(['localhost', '*', '0.0.0.0:8797', '[::]', '1'])('refuses %j', (set) => {
  expect(() => relayHost({ FLUX3_RELAY_HOST: set })).toThrow(SettingError);
});
