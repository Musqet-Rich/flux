import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import { buffer } from 'node:stream/consumers';

interface Held {
  readonly type: string;
  readonly bytes: Buffer;
}

interface Reply {
  readonly status: number;
  readonly headers?: Record<string, string>;
  readonly held?: Held;
}

const digestOf = (bytes: Uint8Array): string =>
  `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

// Keeps what is pushed, byte for byte, under the path it can be asked for by.
class Shelf {
  readonly #held = new Map<string, Held>();
  readonly #coming = new Map<string, Buffer>();

  read(path: string): Reply {
    if (path === '/v2/') return { status: 200 };
    const held = this.#held.get(path);
    return held === undefined ? { status: 404 } : { status: 200, held };
  }

  write({ method, headers }: IncomingMessage, url: URL, body: Buffer): Reply {
    const path = url.pathname;
    if (method === 'POST') {
      const place = `${path}${randomUUID()}`;
      this.#coming.set(place, body);
      return { status: 202, headers: { location: place, range: '0-0' } };
    }
    if (method === 'PUT' && path.includes('/manifests/')) {
      const held = { type: headers['content-type'] ?? '', bytes: body };
      const digest = digestOf(body);
      this.#held.set(path, held);
      this.#held.set(path.replace(/[^/]+$/u, digest), held);
      return { status: 201, headers: { location: path, 'docker-content-digest': digest } };
    }
    const bytes = Buffer.concat([this.#coming.get(path) ?? Buffer.alloc(0), body]);
    this.#coming.set(path, bytes);
    if (method === 'PATCH') {
      return { status: 202, headers: { location: path, range: `0-${bytes.length - 1}` } };
    }
    const digest = digestOf(bytes);
    if (url.searchParams.get('digest') !== digest) return { status: 400 };
    const place = path.replace(/uploads\/[^/]+$/u, digest);
    this.#held.set(place, { type: 'application/octet-stream', bytes });
    return { status: 201, headers: { location: place, 'docker-content-digest': digest } };
  }
}

const answer = async (
  shelf: Shelf,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> => {
  const url = new URL(request.url ?? '', 'http://registry');
  const isRead = request.method === 'GET' || request.method === 'HEAD';
  const { status, headers, held } = isRead
    ? shelf.read(url.pathname)
    : shelf.write(request, url, await buffer(request));
  const ofHeld = held && {
    'content-type': held.type,
    'content-length': held.bytes.length,
    'docker-content-digest': digestOf(held.bytes),
  };
  response.writeHead(status, { 'content-length': 0, ...headers, ...ofHeld });
  response.end(request.method === 'HEAD' ? undefined : held?.bytes);
};

// A registry on a free port of this machine that takes a push from anybody. It is made for one test and
// holds all in memory. Gives where it is, as Docker names it: by this address it does without encryption.
export const pushRegistry = async (t: TestContext): Promise<string> => {
  const shelf = new Shelf();
  const server = createServer((request, response) => {
    // One that breaks off is Docker's to say.
    answer(shelf, request, response).catch(() => {
      response.destroy();
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  return `127.0.0.1:${port}`;
};
