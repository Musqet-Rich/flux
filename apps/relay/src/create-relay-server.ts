import { hostProof, limits } from '@flux/protocol';
import { getRequestListener } from '@hono/node-server';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

import { createRelayApp } from './create-relay-app.ts';
import { isWebSocket } from './is-web-socket.ts';
import { onUpgrade } from './on-upgrade.ts';
import type { RelayNumbers } from './relay-numbers.ts';
import { relayNumbers } from './relay-numbers.ts';

export interface RelayServerOptions {
  // The folder of the built app.
  appFolder: string;
  // Believe X-Forwarded-For. Only behind a reverse proxy.
  trustProxy: boolean;
  // The address to listen on, this machine only if not given.
  host?: string;
  // For tests.
  askHost?: typeof hostProof.ask;
  numbers?: Partial<RelayNumbers>;
}

export interface RelayServer {
  // Gives the port, which matters when it is asked for 0.
  listen: (port: number) => Promise<number>;
  close: () => Promise<void>;
}

const stop = async (server: Server, sockets: WebSocketServer, goodbyeMs: number): Promise<void> => {
  const closed = once(server, 'close');
  // Neither takes anybody new from here on.
  server.close();
  sockets.close();
  for (const socket of sockets.clients) {
    socket.close(1001, 'relay_stopping');
  }
  const late = setTimeout(() => {
    for (const socket of sockets.clients) socket.terminate();
    server.closeAllConnections();
  }, goodbyeMs);
  await closed;
  clearTimeout(late);
};

// The relay: plain HTTP, and a WebSocket at each room's path. It writes nothing to any log about
// rooms, keys, frames or addresses, not even when something fails.
export const createRelayServer = (options: RelayServerOptions): RelayServer => {
  const numbers = { ...relayNumbers, ...options.numbers };
  const respond = getRequestListener(createRelayApp(options.appFolder).fetch);
  const server = createServer({ shouldUpgradeCallback: isWebSocket }, (request, response) => {
    void respond(request, response);
  });
  const sockets = new WebSocketServer({
    noServer: true,
    // Four bytes more than a frame, for the guest number that a host puts before it.
    maxPayload: limits.frame + 4,
  });
  server.on('upgrade', onUpgrade(sockets, { askHost: hostProof.ask, ...options, numbers }));

  const listen = async (port: number): Promise<number> => {
    server.listen(port, options.host ?? '127.0.0.1');
    await once(server, 'listening');
    const bound = server.address();
    return typeof bound === 'object' && bound !== null ? bound.port : port;
  };

  return { listen, close: () => stop(server, sockets, numbers.goodbyeMs) };
};
