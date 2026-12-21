import { expect, test } from 'vitest';

import type { BoxMethods } from './box-methods.ts';
import { boxMethods } from './box-methods.ts';
import { rpcMethods } from './rpc-methods.ts';

// The device and box calls: their params on the box, each merged into `rpcMethods` as is.

const params: [keyof BoxMethods, unknown, boolean][] = [
  ['pair.request', { devPub: 'p', proof: 'q' }, true],
  ['pair.request', { devPub: 'p' }, false],
  ['push.subscribe', { subscription: { endpoint: 'e' } }, true],
  ['push.subscribe', { subscription: 'e' }, false],
  ['presence.set', { session: 's1' }, true],
  ['presence.set', { session: null }, true],
  ['presence.set', {}, false],
  ['presence.set', { session: 1 }, false],
  ['presence.set', { session: null, visible: true }, true],
  ['presence.set', { session: 's1', visible: 'yes' }, false],
  ['devices.list', {}, true],
  ['devices.list', { x: 1 }, false],
  ['devices.remove', { deviceId: 'd' }, true],
  ['devices.remove', {}, false],
  ['skills.list', {}, true],
  ['skills.write', { name: 'tidy', body: 'b' }, true],
  ['skills.write', { name: '../x', body: 'b' }, false],
  ['skills.delete', { name: 'tidy' }, true],
  ['skills.delete', { name: '' }, false],
  [
    'pwa.sample',
    { level: 'amber', cause: 'change', domNodes: 1, eventsPerSecond: 0, messages: 0 },
    true,
  ],
  ['pwa.sample', { level: 'amber', cause: 'change' }, false],
  ['manual.read', {}, true],
  ['manual.read', { x: 1 }, false],
];

test.each(params)('%s params %j accepted=%s', (method, value, expected) => {
  expect(boxMethods.params[method](value)).toBe(expected);
  expect(rpcMethods[method]).toBe(boxMethods.params[method]);
});
