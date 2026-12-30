import { once } from 'node:events';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import { createServer, request } from 'node:http';
import type { Server } from 'node:net';
import { buffer } from 'node:stream/consumers';
import { onTestFinished } from 'vitest';

import type { PostParts } from '../src/push/post-push.ts';
import { bell } from './bell.ts';

export interface Posted {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

export interface PushService {
  port: number;
  // What has come, in order.
  got: Posted[];
  until: (count: number) => Promise<void>;
  // How it answers from now on. At first with 201.
  answer: (how: (answer: ServerResponse) => void) => void;
}

// What a box is given to send to that service, whatever address the push service has.
export const toService = (port: number): Required<PostParts> => ({
  request: (url, options, answered) => {
    const { pathname } = new URL(url);
    const { lookup: _, ...others } = options;
    return request({ ...others, host: '127.0.0.1', port, path: pathname }, answered);
  },
  lookup: (_name, _options, found) => {
    found(null, []);
  },
});

export const portOf = (server: Server): number => {
  const address = server.address();
  if (address === null || typeof address === 'string') throw new TypeError('it has no port');
  return address.port;
};

const created = (answer: ServerResponse): void => {
  answer.writeHead(201).end();
};

// A push service on this computer. The product never sends to one there, only with `toService`.
export const pushService = async (): Promise<PushService> => {
  const got: Posted[] = [];
  const { ring, until } = bell();
  let answerWith = created;
  const take = async (asked: IncomingMessage, answer: ServerResponse): Promise<void> => {
    const { method = '', url: path = '', headers } = asked;
    got.push({ method, path, headers, body: await buffer(asked) });
    answerWith(answer);
    ring();
  };
  const server = createServer((asked, answer) => {
    void take(asked, answer);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  return {
    port: portOf(server),
    got,
    until: (count) => until(() => got.length >= count),
    answer: (how) => {
      answerWith = how;
    },
  };
};
