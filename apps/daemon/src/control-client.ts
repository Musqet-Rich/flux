import type { RpcErrorCode } from '@flux/protocol';
import { guards } from '@flux/protocol';
import { connect } from 'node:net';
import { join } from 'node:path';

import { DaemonError } from './daemon-error.ts';
import { pairingQr } from './qr/pairing-qr.ts';

// The CLI's side of the control socket (index.ts, script-cli.ts), and the pairing printout `flux
// daemon` and `flux pair` share.

const { isRecord, isString } = guards;

// One request to the running daemon; the socket is the daemon's only local interface. One line
// back, so the reply is accumulated by hand: readline would re-emit the socket's errors on an
// Interface nobody listens to, and would say nothing if the daemon closed without replying.
// Resolves with the reply's `result`; `agent_unavailable` means no daemon answered at all.
const request = (
  dataDir: string,
  sent: Record<string, unknown>,
): Promise<Record<string, unknown>> =>
  new Promise((resolve, reject) => {
    const client = connect(join(dataDir, 'control.sock'));
    // Decoded as a stream, so a character split across chunks of a long reply stays whole.
    client.setEncoding('utf8');
    let buffer = '';
    let settled = false;
    const settle = (outcome: () => void): void => {
      if (settled) return;
      settled = true;
      client.end();
      outcome();
    };
    const fail = (code: RpcErrorCode, message: string): void => {
      settle(() => {
        reject(new DaemonError(code, message));
      });
    };
    client.on('error', (error) => {
      fail('agent_unavailable', `no running daemon (is \`flux daemon\` up?): ${error.message}`);
    });
    client.on('connect', () => {
      client.write(`${JSON.stringify(sent)}\n`);
    });
    client.on('data', (chunk: string) => {
      buffer += chunk;
      const end = buffer.indexOf('\n');
      if (end === -1) return;
      let reply: unknown;
      try {
        reply = JSON.parse(buffer.slice(0, end));
      } catch {
        fail('internal', 'daemon sent an unreadable reply');
        return;
      }
      const result = isRecord(reply) ? reply['result'] : null;
      const refusal = isRecord(reply) && isString(reply['error']) ? reply['error'] : 'refused';
      if (isRecord(result)) {
        settle(() => {
          resolve(result);
        });
      } else fail('internal', `daemon: ${refusal}`);
    });
    client.on('close', () => {
      fail('internal', 'daemon closed without replying');
    });
  });

// The QR is for a person at a terminal; a pipe or journald gets the URL only.
const printPairing = (url: string, invert: boolean): void => {
  if (process.stdout.isTTY) console.log(pairingQr(url, invert));
  console.log(`pair a device within 10 minutes: ${url}`);
};

export const controlClient: { request: typeof request; printPairing: typeof printPairing } = {
  request,
  printPairing,
};
