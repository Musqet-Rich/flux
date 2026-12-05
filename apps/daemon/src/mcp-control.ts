import { guards } from '@flux/protocol';
import { connect } from 'node:net';

import { DaemonError } from './daemon-error.ts';

// The control-socket client both Flux MCP tool sets share (flux-mcp.ts serves the floor tools, or
// the manager tools with --manager): send one request line, resolve the daemon's result.

const { isString, isRecord } = guards;

// `signal` is the MCP call's (flux-mcp.ts): when the client cancels the call, the connection is
// dropped, which aborts the daemon-side handler's own signal (create-control-socket.ts).
export type Control = (request: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>;

// The daemon's one reply line: its result, or the error to reject with.
const replyOf = (line: string): { result: unknown } | { error: string } => {
  let reply: unknown;
  try {
    reply = JSON.parse(line);
  } catch {
    return { error: 'flux daemon sent an unreadable reply' };
  }
  if (isRecord(reply) && reply['ok'] === true) return { result: reply['result'] };
  return { error: isRecord(reply) && isString(reply['error']) ? reply['error'] : 'bad reply' };
};

// One connection per call: the socket is local and calls are rare. One line back, accumulated
// by hand: readline would re-emit the socket's errors on an Interface nobody listens to, and
// would say nothing if the daemon closed without replying. A cancelled call destroys its
// connection, so the daemon sees the close at once and stops the work, with no reply owed.
export const mcpControl =
  (socketPath: string): Control =>
  (request, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted === true) {
        reject(new DaemonError('internal', 'cancelled'));
        return;
      }
      const client = connect(socketPath);
      let buffer = '';
      let settled = false;
      const settle = (outcome: () => void): void => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', cancel);
        client.end();
        outcome();
      };
      const fail = (message: string): void => {
        settle(() => {
          reject(new DaemonError('internal', message));
        });
      };
      const cancel = (): void => {
        fail('cancelled');
        client.destroy();
      };
      signal?.addEventListener('abort', cancel, { once: true });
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
        const reply = replyOf(buffer.slice(0, end));
        if ('error' in reply) fail(reply.error);
        else {
          settle(() => {
            resolve(reply.result);
          });
        }
      });
      client.on('close', () => {
        fail('flux daemon closed without replying');
      });
    });
