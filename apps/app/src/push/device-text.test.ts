import { expect, test } from 'vitest';

import { deviceText } from './device-text.ts';

test.each([
  ['pretend', 'made up'],
  ['insecure', 'https'],
  ['home-screen', 'Add to Home Screen'],
  ['home-screen', 'put it in the field Pairing link there, and tap Pair'],
  ['impossible', 'cannot get notifications'],
  ['refused', 'settings of the browser'],
] as const)('%s says why, whatever else is so, and has no button', (may, words) => {
  const view = { may, is: 'starting' } as const;
  expect(deviceText.say(view)).toContain(words);
  expect(deviceText.canTurnOn(view)).toBe(false);
});

test('otherwise it says how it stands, and why it failed', () => {
  expect(deviceText.say({ may: 'allowed', is: 'on' })).toContain('gets notifications');
  expect(deviceText.say({ may: 'allowed', is: 'failed', code: 'browser' })).toContain('browser');
  expect(deviceText.say({ may: 'allowed', is: 'failed', code: 'unsupported' })).toBe(
    'Not turned on: its box is too old for this.',
  );
  expect(deviceText.canTurnOn({ may: 'not-asked', is: 'off' })).toBe(true);
});
