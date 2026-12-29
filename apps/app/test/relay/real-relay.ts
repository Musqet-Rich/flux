// The real relay on a free port. Not a test itself.
import { afterAll } from 'vitest';

import type { RelayServer } from '../../../relay/src/create-relay-server.ts';
import { createRelayServer } from '../../../relay/src/create-relay-server.ts';

export interface RealRelay {
  url: string;
  port: number;
  // Stops it, and starts it again on the same port.
  restart: () => Promise<void>;
}

const running = new Set<RelayServer>();

// Not after each test: some run side by side.
afterAll(async () => {
  await Promise.all([...running].map((server) => server.close()));
});

const started = async (
  port: number,
  connectionsPerMinute: number,
): Promise<{ server: RelayServer; port: number }> => {
  const server = createRelayServer({
    appFolder: import.meta.dirname,
    trustProxy: false,
    numbers: { goodbyeMs: 50, connectionsPerMinute },
  });
  running.add(server);
  return { server, port: await server.listen(port) };
};

// All tests come from one address, so most of them need more calls a minute than the relay allows.
export const realRelay = async (perMinute = 10_000): Promise<RealRelay> => {
  let { server, port } = await started(0, perMinute);
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    restart: async () => {
      running.delete(server);
      await server.close();
      ({ server, port } = await started(port, perMinute));
    },
  };
};
