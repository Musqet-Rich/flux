import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { afterEach } from 'vitest';

import type { RelayServer, RelayServerOptions } from '../../relay/src/create-relay-server.ts';
import { createRelayServer } from '../../relay/src/create-relay-server.ts';
import type { Person } from './people.ts';
import type { Inbox } from './inbox.ts';
import { inbox } from './inbox.ts';
import type { Talk } from './talk.ts';
import { talk } from './talk.ts';

export interface RealRelay {
  url: URL;
  port: number;
  stop: () => Promise<void>;
}

const running = new Set<RelayServer>();

afterEach(async () => {
  const all = [...running];
  running.clear();
  await Promise.all(all.map((server) => server.close()));
});

export type RelayNumbers = NonNullable<RelayServerOptions['numbers']>;

// The relay itself, on a free port, or on the one that it had. Its numbers are the real ones, but for those given.
export const realRelay = async (port = 0, numbers: RelayNumbers = {}): Promise<RealRelay> => {
  const server = createRelayServer({
    appFolder: tmpdir(),
    trustProxy: false,
    numbers: { goodbyeMs: 50, ...numbers },
  });
  running.add(server);
  const bound = await server.listen(port);
  return {
    port: bound,
    url: new URL(`http://127.0.0.1:${bound}`),
    stop: async () => {
      running.delete(server);
      await server.close();
    },
  };
};

export interface Caller extends Talk {
  // What the relay says: `host_joined`, `host_left`, `no_host`, or `joined`.
  texts: Inbox<string>;
  got: Inbox<Uint8Array<ArrayBuffer>>;
  // Sends what is sealed already.
  send: (sealed: Uint8Array<ArrayBuffer>) => void;
  closed: Promise<void>;
  close: () => void;
}

// Somebody who calls a box through the relay, as an app does it: with the platform's own WebSocket.
export const callBox = async (
  { url }: RealRelay,
  who: Person,
  box: { id: string; pair: { publicKey: string } },
): Promise<Caller> => {
  const socket = new WebSocket(new URL(`/v3/${box.id}`, url.href.replace('http', 'ws')));
  socket.binaryType = 'arraybuffer';
  const [texts, got] = [inbox<string>(), inbox<Uint8Array<ArrayBuffer>>()];
  socket.addEventListener('message', (event) => {
    const data: unknown = event.data;
    if (data instanceof ArrayBuffer) got.put(new Uint8Array(data));
    else {
      const message = JSON.parse(String(data)) as { type?: string };
      texts.put(message.type ?? 'joined');
    }
  });
  const { promise: closed, resolve } = Promise.withResolvers<void>();
  socket.addEventListener('close', () => {
    resolve();
  });
  await once(socket, 'open');
  socket.send(JSON.stringify({ v: 3, role: 'guest' }));
  await texts.next();
  const close = (): void => {
    socket.close();
  };
  const send = (sealed: Uint8Array<ArrayBuffer>): void => {
    socket.send(sealed);
  };
  return { ...talk(who.pair, box.pair.publicKey, { send, got }), texts, got, send, closed, close };
};
