import { once } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { request } from 'node:http';
import type { Socket } from 'node:net';

import { fakeAskHost } from './fake-ask-host.ts';

export const room = 'A'.repeat(22);
export const otherRoom = 'B'.repeat(22);

export interface Client {
  socket: WebSocket;
  // Sends text as it is, bytes as they are and anything else as JSON.
  send: (data: unknown) => void;
  // The next message, text or a list of bytes.
  next: () => Promise<unknown>;
  closed: Promise<{ code: number; reason: string }>;
}

const connect = async (port: number, path = `/v3/${room}`): Promise<Client> => {
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  socket.binaryType = 'arraybuffer';
  const messages: unknown[] = [];
  const readers: ((message: unknown) => void)[] = [];
  socket.addEventListener('message', (event) => {
    const data: unknown = event.data;
    const message = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    const reader = readers.shift();
    if (reader === undefined) messages.push(message);
    else reader(message);
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.addEventListener('close', ({ code, reason }) => {
      resolve({ code, reason });
    });
  });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => {
      resolve();
    });
    socket.addEventListener('error', () => {
      reject(new TypeError('no connection'));
    });
  });
  return {
    socket,
    closed,
    send: (data) => {
      if (typeof data === 'string') socket.send(data);
      else socket.send(data instanceof Uint8Array ? data : JSON.stringify(data));
    },
    next: () =>
      messages.length > 0
        ? Promise.resolve(messages.shift())
        : new Promise((resolve) => {
            readers.push(resolve);
          }),
  };
};

// Joins as a guest and reads the answer.
const guest = async (port: number, name = room): Promise<Client> => {
  const client = await connect(port, `/v3/${name}`);
  client.send({ v: 3, role: 'guest' });
  await client.next();
  return client;
};

// Joins as the host with the right key and reads the answer.
const host = async (port: number, name = room): Promise<Client> => {
  const client = await connect(port, `/v3/${name}`);
  client.send({ v: 3, role: 'host', key: fakeAskHost.keyOf(name) });
  await client.next();
  client.send({ proof: fakeAskHost.rightProof });
  await client.next();
  return client;
};

// A request for a WebSocket made by hand, for a header or a refusal that WebSocket hides.
const upgrade = (port: number, path: string, headers: Record<string, string> = {}): ClientRequest =>
  request({
    host: '127.0.0.1',
    port,
    path,
    headers: {
      connection: 'Upgrade',
      upgrade: 'websocket',
      'sec-websocket-version': '13',
      'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', // RFC 6455's example, secrets-allow
      ...headers,
    },
  }).end();

// The status of the answer: 101 if it became a WebSocket, which stays open.
const status = async (
  port: number,
  path: string,
  headers?: Record<string, string>,
): Promise<number | undefined> => {
  const asked = upgrade(port, path, headers);
  const [response] = (await Promise.race([once(asked, 'upgrade'), once(asked, 'response')])) as [
    IncomingMessage,
  ];
  return response.statusCode;
};

// A connection that has joined and then does nothing by itself: it answers no ping, and while it
// is paused it reads nothing. WebSocket can do neither. `address` is where it comes from, for a
// relay that trusts its proxy.
const bare = async (
  port: number,
  role: 'guest' | 'host',
  name = room,
  address = '192.0.2.1',
): Promise<Socket> => {
  const asked = upgrade(port, `/v3/${name}`, { 'x-forwarded-for': address });
  const [, socket] = (await once(asked, 'upgrade')) as [IncomingMessage, Socket];
  // The relay may cut it off while a test is still writing.
  socket.on('error', () => {});
  const say = async (message: object, answer: string): Promise<void> => {
    const text = Buffer.from(JSON.stringify(message));
    // One text frame with a mask of zeros, so the bytes go as they are. Up to 125 of them.
    socket.write(Buffer.concat([Buffer.from([0x81, 0x80 + text.length, 0, 0, 0, 0]), text]));
    // Not just any data: a ping may come first.
    await new Promise<void>((resolve) => {
      const read = (data: Buffer): void => {
        if (!data.includes(answer)) return;
        socket.off('data', read);
        resolve();
      };
      socket.on('data', read);
    });
  };
  if (role === 'guest') await say({ v: 3, role }, 'ok');
  else {
    await say({ v: 3, role, key: fakeAskHost.keyOf(name) }, 'prove');
    await say({ proof: fakeAskHost.rightProof }, 'ok');
  }
  socket.pause();
  return socket;
};

export const relayClient = { connect, guest, host, status, bare };
