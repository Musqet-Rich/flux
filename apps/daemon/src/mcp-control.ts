import { guards } from '@flux/protocol';
import { connect } from 'node:net';

import { controlLost } from './control-lost.ts';
import { DaemonError } from './daemon-error.ts';

// The control-socket client both Flux MCP tool sets share (flux-mcp.ts serves the floor tools, or
// the manager tools with --manager): send one request line, resolve the daemon's result.

const { isString, isRecord } = guards;

// `signal` is the MCP call's (flux-mcp.ts): when the client cancels the call, the connection is
// dropped, which aborts the daemon-side handler's own signal (create-control-socket.ts).
export type Control = (request: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>;

// The daemon's one reply line: its result, or the error to reject with. A wait its stop cut short
// is answered `stopping`, which is the connection lost (control-lost.ts) as much as a close is.
const replyOf = (line: string): { result: unknown } | { error: DaemonError } => {
  let reply: unknown;
  try {
    reply = JSON.parse(line);
  } catch {
    return { error: new DaemonError('internal', 'flux daemon sent an unreadable reply') };
  }
  if (isRecord(reply) && reply['ok'] === true) return { result: reply['result'] };
  const error = isRecord(reply) && isString(reply['error']) ? reply['error'] : 'bad reply';
  if (error === controlLost.stopping) return { error: controlLost.dropped() };
  return { error: new DaemonError('internal', error) };
};

// One connection per call: the socket is local and calls are rare. One line back, accumulated
// by hand: readline would re-emit the socket's errors on an Interface nobody listens to, and
// would say nothing if the daemon closed without replying. A cancelled call destroys its
// connection, so the daemon sees the close at once and stops the work, with no reply owed. A
// connection that breaks or closes unanswered rejects with controlLost's `dropped`, one never made
// with its `unreachable`, so a wait can tell a restart from the daemon's own refusal.
const exchange = (
  socketPath: string,
  request: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const client = connect(socketPath);
    let buffer = '';
    let settled = false;
    let connected = false;
    const settle = (outcome: () => void): void => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', cancel);
      client.end();
      outcome();
    };
    const fail = (error: DaemonError): void => {
      settle(() => {
        reject(error);
      });
    };
    const cancel = (): void => {
      fail(new DaemonError('internal', 'cancelled'));
      client.destroy();
    };
    signal?.addEventListener('abort', cancel, { once: true });
    client.on('error', (error) => {
      fail(connected ? controlLost.dropped() : controlLost.unreachable(error.message));
    });
    client.on('connect', () => {
      connected = true;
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
      fail(controlLost.dropped());
    });
  });

// A call cancelled before it starts never reaches the daemon.
export const mcpControl =
  (socketPath: string): Control =>
  (request, signal) =>
    signal?.aborted === true
      ? Promise.reject(new DaemonError('internal', 'cancelled'))
      : exchange(socketPath, request, signal);
