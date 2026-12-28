import type { RawData, WebSocket } from 'ws';

import { Outbox } from './outbox.ts';
import type { ConnectionOptions } from './relay-connection.ts';
import { RelayConnection } from './relay-connection.ts';
import { socketPeer } from './socket-peer.ts';
import type { SilenceOptions } from './watch-silence.ts';
import { watchSilence } from './watch-silence.ts';

export type AcceptOptions = Omit<ConnectionOptions, 'peer'> & SilenceOptions;

const toText = (data: RawData): string => {
  if (Array.isArray(data)) return Buffer.concat(data).toString();
  return (data instanceof ArrayBuffer ? Buffer.from(data) : data).toString();
};

// Ties a new WebSocket to a connection of its own.
export const acceptSocket = (socket: WebSocket, options: AcceptOptions): void => {
  const outbox: Outbox = new Outbox(socket, () => {
    silence.onLeft();
  });
  const silence = watchSilence(socket, () => outbox.isWaiting, options);
  const connection = new RelayConnection({ ...options, peer: socketPeer(socket, outbox) });
  // Binary messages then come as an ArrayBuffer of their own; text comes as a Buffer all the same.
  socket.binaryType = 'arraybuffer';
  socket.on('message', (data, isBinary) => {
    if (isBinary && data instanceof ArrayBuffer) connection.onData(new Uint8Array(data));
    else connection.onText(toText(data));
  });
  socket.on('close', () => {
    connection.onClose();
  });
  // `ws` closes the connection itself after an error, such as a message that is too big.
  socket.on('error', () => {});
};
