import { once } from 'node:events';
import { createServer } from 'node:net';
import { expect, test } from 'vitest';

import { relayPort } from './relay-port.ts';
import { trustProxy } from './trust-proxy.ts';
import { whyNotStarted } from './why-not-started.ts';

const thrownBy = (run: () => unknown): unknown => {
  try {
    return run();
  } catch (error) {
    return error;
  }
};

test('a port that is taken is said, with what to do', async () => {
  const first = createServer().listen(0, '127.0.0.1');
  await once(first, 'listening');
  const second = createServer().listen(Object.assign({ host: '127.0.0.1' }, first.address()));
  const [error] = await once(second, 'error');
  first.close();
  expect(whyNotStarted(error, 8797)).toBe(
    'port 8797 is taken by another program. Stop that one, or set FLUX3_RELAY_PORT to a free port.',
  );
});

test('an address that this machine does not have is said', async () => {
  // Kept for documents, so no machine has it.
  const server = createServer().listen(0, '192.0.2.1');
  const [error] = await once(server, 'error');
  expect(whyNotStarted(error, 8797)).toBe(
    'this machine does not have the address in FLUX3_RELAY_HOST.',
  );
});

test('a setting that is refused is said in its own words', () => {
  const v2 = thrownBy(() => relayPort({ FLUX3_RELAY_PORT: '8787' }));
  expect(whyNotStarted(v2)).toMatch(/^FLUX3_RELAY_PORT is 8787, which is V2's/u);
  const proxy = thrownBy(() => trustProxy({ FLUX3_TRUST_PROXY: 'yes' }));
  expect(whyNotStarted(proxy, 8797)).toBe('FLUX3_TRUST_PROXY has to be 0 or 1');
});

test('anything else is a fault, and is shown whole', () => {
  expect(whyNotStarted(new TypeError('made up'), 8797)).toBeUndefined();
  expect(whyNotStarted('made up', 8797)).toBeUndefined();
});
