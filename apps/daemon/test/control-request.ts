import { connect } from 'node:net';

import type { Daemon } from '../src/create-daemon.ts';

// One request on a running daemon's control socket, as an agent's tool makes it, and its one-line
// reply.
export const controlRequest =
  (daemon: () => Daemon) =>
  (request: object): Promise<unknown> =>
    new Promise((resolve) => {
      const client = connect(daemon().controlSocket, () => {
        client.write(`${JSON.stringify(request)}\n`);
      });
      client.once('data', (chunk: Buffer) => {
        client.end();
        resolve(JSON.parse(chunk.toString()));
      });
    });
