import { once } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import type { Socket } from 'node:net';
import { onTestFinished } from 'vitest';

import type { ReleaseToMake } from '../src/release/make-manifest.ts';
import type { ReleaseSource } from '../src/update/release-source.ts';
import type { MadeRelease, TestKey } from './made-release.ts';
import { madeRelease } from './made-release.ts';
import { portOf } from './push-service.ts';
import type { OnFinished } from './temp-folder.ts';

type Answer = (answer: ServerResponse, asked: IncomingMessage) => unknown;

export interface StandInReleases {
  // What fluxd is given in place of GitHub.
  readonly source: ReleaseSource;
  readonly origin: string;
  // The paths that were asked for, in order.
  readonly asked: string[];
  // A key that `keys` trusts.
  readonly key: TestKey;
  readonly keys: readonly string[];
  // Publishes one, signed with that key unless another is given. The last one is the first in the list.
  readonly publish: (version: string, about?: Partial<ReleaseToMake>, key?: TestKey) => MadeRelease;
  // A release with this tag and these files, whatever they are.
  readonly put: (tag: string, files: Readonly<Record<string, Uint8Array>>) => void;
  // How one path is answered from now on.
  readonly answer: (path: string, how: Answer) => void;
}

const sent =
  (bytes: Uint8Array | string): Answer =>
  (answer) => {
    answer.end(bytes);
  };

export const redirectTo =
  (address: string): Answer =>
  (answer) => {
    answer.writeHead(302, { location: address }).end();
  };

// Answers on this computer until the test is over, or what else is given. Gives the address.
const serve = async (how: Answer, onFinished: OnFinished): Promise<string> => {
  const sockets = new Set<Socket>();
  const server = createServer((request, answer) => {
    how(answer, request);
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  onFinished(() => {
    server.close();
    for (const socket of sockets) socket.destroy();
    return Promise.resolve();
  });
  return `http://127.0.0.1:${String(portOf(server))}`;
};

// The part of GitHub that fluxd asks for its releases, on this computer.
export const standInReleases = async (
  onFinished: OnFinished = onTestFinished,
): Promise<StandInReleases> => {
  const [asked, tags]: [string[], string[]] = [[], []];
  const paths = new Map<string, Answer>();
  const list: Answer = (answer, { url = '' }) => {
    const query = new URL(url, 'http://127.0.0.1').searchParams;
    const [page, many] = [Number(query.get('page')), Number(query.get('per_page'))];
    // More than fluxd wants to know, as GitHub does.
    const all = tags.map((tag) => ({ tag_name: tag, name: 'Words of the release', body: 'x' }));
    answer.end(JSON.stringify(all.slice((page - 1) * many, page * many)));
  };
  paths.set('/list', list);
  const origin = await serve((answer, request) => {
    const { url = '' } = request;
    asked.push(url);
    const how = paths.get(url.split('?')[0] ?? '');
    if (how === undefined) answer.writeHead(404).end('Not Found');
    else how(answer, request);
  }, onFinished);
  const own = madeRelease.testKey();
  const put: StandInReleases['put'] = (tag, files) => {
    tags.unshift(tag);
    for (const [name, bytes] of Object.entries(files)) {
      paths.set(`/files/${tag}/${name}`, sent(bytes));
    }
  };
  return {
    source: { list: `${origin}/list`, files: `${origin}/files` },
    origin,
    asked,
    key: own,
    keys: [own.trusted],
    put,
    publish: (version, about = {}, { key } = own) => {
      const release = madeRelease.signed(key, { version, ...about });
      put(`v${version}`, {
        ...Object.fromEntries(about.files ?? madeRelease.files),
        'manifest.json': release.manifest,
        'manifest.json.sig': release.signature,
      });
      return release;
    },
    answer: (path, how) => {
      paths.set(path, how);
    },
  };
};
