import { serve } from '@hono/node-server';

import { createRelayApp } from './create-relay-app.ts';
import { relayPort } from './relay-port.ts';

// Entry point. FLUX3_RELAY_PORT sets the port (default 8797; 0 takes any free one). The name is
// not V2's FLUX_RELAY_PORT, so a relay of each can run from one environment. Loopback only: a
// reverse proxy in front terminates TLS.
const hostname = '127.0.0.1';
const port = relayPort(process.env);

const server = serve({ fetch: createRelayApp().fetch, hostname, port }, (bound) => {
  console.log(`flux relay listening on http://${hostname}:${bound.port}`);
});

const shutdown = (): void => {
  server.close();
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
