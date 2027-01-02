import { guestFrame } from '@flux/protocol';
import { once } from 'node:events';
import { afterEach } from 'vitest';
import type { WebSocket as ServerSocket } from 'ws';
import { WebSocketServer } from 'ws';

import type { Inbox } from './inbox.ts';
import { inbox } from './inbox.ts';

type Bytes = Uint8Array<ArrayBuffer>;

// A connection of fluxd, as the relay sees it.
export interface Caller {
  // The path it asked for, with the id of the room.
  path: string;
  socket: ServerSocket;
  // What it sent.
  texts: Inbox<unknown>;
  data: Inbox<Bytes>;
  // Text as it is, anything else as JSON.
  say: (message: unknown) => void;
  // Data from a guest.
  from: (guest: number, sealed: Bytes) => void;
  // Reads its first message and lets it in, without asking for its key.
  letIn: () => Promise<void>;
  // Pings, and waits for the pong: by then everything before it was read as well.
  ping: () => Promise<void>;
  // The code it was closed with.
  closed: Promise<number>;
}

export interface BadRelay {
  url: URL;
  callers: Inbox<Caller>;
  // Fails if somebody has called by now whom the test has not taken.
  nobody: () => Promise<void>;
}

const running: WebSocketServer[] = [];

afterEach(async () => {
  await Promise.all(
    running.splice(0).map(async (server) => {
      for (const socket of server.clients) socket.terminate();
      const closed = once(server, 'close');
      server.close();
      await closed;
    }),
  );
});

const callerOn = (socket: ServerSocket, path: string): Caller => {
  const texts = inbox<unknown>();
  const data = inbox<Bytes>();
  const { promise: closed, resolve } = Promise.withResolvers<number>();
  socket.on('message', (message: Buffer, isBinary) => {
    if (isBinary) data.put(new Uint8Array(message));
    else texts.put(JSON.parse(message.toString()));
  });
  socket.on('error', () => {});
  socket.on('close', resolve);
  const say = (message: unknown): void => {
    socket.send(typeof message === 'string' ? message : JSON.stringify(message));
  };
  return {
    path,
    socket,
    texts,
    data,
    say,
    closed,
    from: (guest, sealed) => {
      socket.send(guestFrame.write({ guest, sealed }));
    },
    letIn: async () => {
      await texts.next();
      say({ ok: true });
    },
    ping: async () => {
      const pong = once(socket, 'pong');
      socket.ping();
      await pong;
    },
  };
};

// Does only what the test says, which may be anything. It answers pings only if it is asked to.
export const badRelay = async (options: { autoPong?: boolean } = {}): Promise<BadRelay> => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0, autoPong: false, ...options });
  running.push(server);
  const callers = inbox<Caller>();
  server.on('connection', (socket, { url = '' }) => {
    callers.put(callerOn(socket, url));
  });
  await once(server, 'listening');
  const bound = server.address();
  const port = typeof bound === 'object' && bound !== null ? bound.port : 0;
  const nobody = async (): Promise<void> => {
    // Whoever had called before this one would be here first.
    const later = new WebSocket(`ws://127.0.0.1:${port}/later`);
    const { path } = await callers.next();
    later.close();
    if (path !== '/later') throw new TypeError(`somebody has called: ${path}`);
  };
  return { url: new URL(`http://127.0.0.1:${port}`), callers, nobody };
};
