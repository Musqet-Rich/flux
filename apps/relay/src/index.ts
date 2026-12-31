import { isIPv6 } from 'node:net';

import { appFolder } from './app-folder.ts';
import { createRelayServer } from './create-relay-server.ts';
import { relayHost } from './relay-host.ts';
import { relayPort } from './relay-port.ts';
import { trustProxy } from './trust-proxy.ts';
import { whyNotStarted } from './why-not-started.ts';

// Entry point. It is set up by environment variables only:
//
//   FLUX3_RELAY_PORT   the port, 8797 if not set; 0 takes any free one
//   FLUX3_RELAY_HOST   the address to listen on, 127.0.0.1 if not set
//   FLUX3_TRUST_PROXY  1 behind a reverse proxy, or all its connections count as one address
//   FLUX3_APP_DIR      the built app, apps/app/dist if not set
//
// The names are not V2's, so a relay of each can run from one environment. A reverse proxy in front
// terminates TLS. In a container it is somewhere else, so there the relay listens on all addresses.
const start = async (port: number): Promise<void> => {
  const host = relayHost(process.env);
  const relay = createRelayServer({
    host,
    appFolder: appFolder(process.env),
    trustProxy: trustProxy(process.env),
  });
  const shown = isIPv6(host) ? `[${host}]` : host;
  console.log(`flux relay listening on http://${shown}:${await relay.listen(port)}`);

  // The program ends by itself once everything is closed. Any second signal ends it at once, since
  // nobody listens for one any more.
  const shutdown = (): void => {
    process.off('SIGINT', shutdown);
    process.off('SIGTERM', shutdown);
    void relay.close();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

let port: number | undefined;
try {
  port = relayPort(process.env);
  await start(port);
} catch (error) {
  const why = whyNotStarted(error, port);
  if (why === undefined) throw error;
  console.error(`flux relay: ${why}`);
  process.exitCode = 1;
}
