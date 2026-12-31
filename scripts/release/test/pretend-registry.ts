import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

// What a registry has: manifests by tag or digest, and blobs by digest.
export interface Stored {
  readonly manifests: ReadonlyMap<string, Uint8Array>;
  readonly blobs: ReadonlyMap<string, Uint8Array>;
}

const forAll = '{"token":"for-all"}'; // secrets-allow

// A registry on a free port of this machine that can only be read. Like GitHub's and Docker's it
// wants a token, which it gives to everybody, and a private one gives to nobody.
export const pretendRegistry = async (
  name: string,
  stored: Stored,
  isPublic = true,
): Promise<{ address: string; close: () => void }> => {
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? '', 'http://registry');
    if (pathname === '/token') {
      const right = searchParams.get('scope') === `repository:${name}:pull` && isPublic;
      response.writeHead(right ? 200 : 403).end(right ? forAll : '{"errors":[]}');
      return;
    }
    if (request.headers.authorization !== 'Bearer for-all') {
      const realm = `http://${request.headers.host}/token`;
      response
        .writeHead(401, { 'www-authenticate': `Bearer realm="${realm}",service="pretend"` })
        .end();
      return;
    }
    const [kind, reference = ''] = pathname.replace(`/v2/${name}/`, '').split('/');
    const found = (kind === 'manifests' ? stored.manifests : stored.blobs).get(reference);
    const type = /"mediaType": ?"([^"]+)"/u.exec(kind === 'manifests' ? String(found) : '')?.[1];
    response
      .writeHead(
        found === undefined ? 404 : 200,
        type === undefined ? {} : { 'content-type': type },
      )
      .end(found);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return {
    address: `http://127.0.0.1:${port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
};
