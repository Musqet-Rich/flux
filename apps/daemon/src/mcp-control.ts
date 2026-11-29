import { guards } from '@flux/protocol';
import { connect } from 'node:net';

import { DaemonError } from './daemon-error.ts';

// The control-socket client both Flux MCP tool sets share (flux-mcp.ts serves the floor tools, or
// the manager tools with --manager): send one request line, resolve the daemon's result.

const { isString, isRecord } = guards;

export type Control = (request: Record<string, unknown>) => Promise<unknown>;

// One connection per call: the socket is local and calls are rare. One line back, accumulated
// by hand: readline would re-emit the socket's errors on an Interface nobody listens to, and
// would say nothing if the daemon closed without replying.
export const mcpControl =
  (socketPath: string): Control =>
  (request) =>
    new Promise((resolve, reject) => {
      const client = connect(socketPath);
      let buffer = '';
      let settled = false;
      const settle = (outcome: () => void): void => {
        if (settled) return;
        settled = true;
        client.end();
        outcome();
      };
      const fail = (message: string): void => {
        settle(() => {
          reject(new DaemonError('internal', message));
        });
      };
      client.on('error', (error) => {
        fail(`flux daemon unreachable: ${error.message}`);
      });
      client.on('connect', () => {
        client.write(`${JSON.stringify(request)}\n`);
      });
      client.on('data', (chunk: Buffer) => {
        buffer += chunk.toString();
        const end = buffer.indexOf('\n');
        if (end === -1) return;
        let reply: unknown;
        try {
          reply = JSON.parse(buffer.slice(0, end));
        } catch {
          fail('flux daemon sent an unreadable reply');
          return;
        }
        if (isRecord(reply) && reply['ok'] === true) {
          settle(() => {
            resolve(reply['result']);
          });
        } else fail(isRecord(reply) && isString(reply['error']) ? reply['error'] : 'bad reply');
      });
      client.on('close', () => {
        fail('flux daemon closed without replying');
      });
    });
