import { once } from 'node:events';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, test } from 'vitest';

import { NoAnswer } from './no-answer.ts';
import { openRegistry } from './open-registry.ts';
import { pretendImage } from './test/pretend-image.ts';
import { pretendRegistry } from './test/pretend-registry.ts';

const bytes = Buffer.from('{"mediaType":"x/y"}');
const digest = pretendImage.digestOf(bytes);
const other = pretendImage.digestOf(Buffer.from('other'));

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0)) close();
});

const open = async (isPublic: boolean) => {
  const stored = {
    manifests: new Map([['3.0.0', bytes]]),
    // The second is not what its digest says.
    blobs: new Map([
      [digest, bytes],
      [other, bytes],
    ]),
  };
  const { address, close } = await pretendRegistry('flux/relay', stored, isPublic);
  closing.push(close);
  return openRegistry(address, 'flux/relay', 'Make it public.');
};

test('a tag gives the manifest and the digest of what came', async () => {
  const registry = await open(true);
  expect(await registry.manifest('3.0.0')).toEqual({
    digest,
    type: 'x/y',
    bytes: new Uint8Array(bytes),
  });
  expect(await registry.blob(digest)).toEqual(new Uint8Array(bytes));
});

test('something else than what the digest says is refused', async () => {
  await expect((await open(true)).blob(other)).rejects.toThrow(`something else than ${other}`);
});

test('one that is missing is said, as something that is known', async () => {
  const asked = (await open(true)).manifest('3.0.1');
  await expect(asked).rejects.toThrow('does not have flux/relay (3.0.1): it answers 404.');
  await expect(asked).rejects.not.toThrow(NoAnswer);
});

test('one that is not public is said, with what to do', async () => {
  const asked = (await open(false)).manifest('3.0.0');
  await expect(asked).rejects.toThrow('it answers 401.\nMake it public.');
  await expect(asked).rejects.toThrow(NoAnswer);
});

const answering = async (listener: RequestListener): Promise<string> => {
  const server = createServer(listener).listen(0, '127.0.0.1');
  closing.push(() => {
    server.closeAllConnections();
    server.close();
  });
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
};

test.each([
  [403, 'it answers 403.\nMake it public.'],
  [500, 'it answers 500.'],
])('with the answer %i nothing is known', async (status, words) => {
  const address = await answering((_, response) => {
    response.writeHead(status).end();
  });
  const asked = openRegistry(address, 'x', 'Make it public.').manifest('3.0.0');
  await expect(asked).rejects.toThrow(new RegExp(`${words}$`, 'u'));
  await expect(asked).rejects.toThrow(NoAnswer);
});

test.each<[string, RequestListener]>([
  ['does not come', (request) => void request.resume()],
  ['does not come to its end', (_, response) => void response.writeHead(200).write('x')],
])('an answer that %s is not waited for', async (_, listener) => {
  const asked = openRegistry(await answering(listener), 'x', '', 50).manifest('3.0.0');
  await expect(asked).rejects.toThrow(NoAnswer);
});

test('a registry that is not there is said', async () => {
  const { address, close } = await pretendRegistry('x', { manifests: new Map(), blobs: new Map() });
  close();
  await expect(openRegistry(address, 'x').manifest('3.0.0')).rejects.toThrow(/does not answer/u);
});
