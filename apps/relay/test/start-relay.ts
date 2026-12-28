import { tmpdir } from 'node:os';
import { afterEach } from 'vitest';

import type { RelayServer, RelayServerOptions } from '../src/create-relay-server.ts';
import { createRelayServer } from '../src/create-relay-server.ts';
import { fakeAskHost } from './fake-ask-host.ts';

const running: RelayServer[] = [];

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.close()));
});

// The real relay on a free port, stopped after the test.
export const startRelay = async (
  numbers: RelayServerOptions['numbers'] = {},
  options: Partial<RelayServerOptions> = {},
): Promise<number> => {
  const server = createRelayServer({
    askHost: fakeAskHost,
    appFolder: tmpdir(),
    trustProxy: false,
    numbers: { goodbyeMs: 50, ...numbers },
    ...options,
  });
  running.push(server);
  return server.listen(0);
};
