import type { hostProof } from '@flux/protocol';
import { roomPath } from '@flux/protocol';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { WebSocketServer } from 'ws';

import { acceptSocket } from './accept-socket.ts';
import { addressKey } from './address-key.ts';
import { createAddressLimits } from './create-address-limits.ts';
import { createRooms } from './create-rooms.ts';
import type { RelayNumbers } from './relay-numbers.ts';

export interface UpgradeOptions {
  askHost: typeof hostProof.ask;
  trustProxy: boolean;
  numbers: RelayNumbers;
}

type OnUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => void;

const refuse = (socket: Duplex, status: '404 Not Found' | '429 Too Many Requests'): void => {
  const destroy = (): void => {
    socket.destroy();
  };
  socket.on('error', destroy);
  socket.once('finish', destroy);
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
};

// What happens to a request for a WebSocket: into the room its path names, or refused.
export const onUpgrade = (
  sockets: WebSocketServer,
  { askHost, trustProxy, numbers }: UpgradeOptions,
): OnUpgrade => {
  const rooms = createRooms(numbers);
  const addresses = createAddressLimits({
    perMinute: numbers.connectionsPerMinute,
    open: numbers.openPerAddress,
  });
  return (request, socket, head) => {
    const [path = ''] = (request.url ?? '').split('?');
    const room = roomPath.read(path);
    if (room === undefined) {
      refuse(socket, '404 Not Found');
      return;
    }
    const address = addressKey(request, trustProxy);
    const release = addresses.admit(address);
    if (release === undefined) {
      refuse(socket, '429 Too Many Requests');
      return;
    }
    socket.once('close', release);
    sockets.handleUpgrade(request, socket, head, (webSocket) => {
      acceptSocket(webSocket, { room, address, rooms, askHost, ...numbers });
    });
  };
};
