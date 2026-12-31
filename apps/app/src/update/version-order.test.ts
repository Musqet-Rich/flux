import { expect, test } from 'vitest';

import { versionOrder } from './version-order.ts';

test('a build by hand comes before every candidate, and a release after them', () => {
  const inOrder = [
    '2.9.9',
    '3.0.0-dev',
    '3.0.0-rc.1',
    '3.0.0-rc.2',
    '3.0.0-rc.10',
    '3.0.0',
    '3.0.1',
  ];
  const newer = inOrder.map((one) => inOrder.filter((other) => versionOrder.isNewer(one, other)));
  expect(newer).toEqual(inOrder.map((_one, at) => inOrder.slice(0, at)));
});

test.each(['', 'later', '3.0', '3.0.0-beta.1', '3.0.0-rc.1 <b>', '<b>9.0.0</b>'])(
  'what is no version is neither newer nor older: %s',
  (text) => {
    expect(versionOrder.isNewer(text, '3.0.0')).toBe(false);
    expect(versionOrder.isNewer('3.0.0', text)).toBe(false);
  },
);
