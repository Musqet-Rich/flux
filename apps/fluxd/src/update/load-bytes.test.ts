import { once } from 'node:events';
import type { ServerResponse } from 'node:http';
import { gzipSync } from 'node:zlib';
import { expect, test } from 'vitest';

import { redirectTo, standInReleases } from '../../test/stand-in-releases.ts';
import type { ToLoad } from './load-bytes.ts';
import { loadBytes } from './load-bytes.ts';

const { signal } = new AbortController();

const toLoad = (origin: string, about: Partial<ToLoad> = {}): ToLoad => ({
  url: `${origin}/it`,
  max: 1000,
  within: 10_000,
  signal,
  ...about,
});

// Goes on for as long as somebody reads.
const endless = (answer: ServerResponse): void => {
  const more = (): void => {
    if (answer.destroyed) return;
    answer.write('x', () => {
      setImmediate(more);
    });
  };
  more();
};

const unreachable = { ok: false, why: 'unreachable' };

test('loads something whole, up to the last byte that is allowed', async () => {
  const { origin, answer } = await standInReleases();
  answer('/it', (it) => it.end('x'.repeat(1000)));
  const loaded = await loadBytes(toLoad(origin));
  expect(loaded).toEqual({ ok: true, bytes: Buffer.from('x'.repeat(1000)) });
});

test('refuses one byte more', async () => {
  const { origin, answer } = await standInReleases();
  answer('/it', (it) => it.end('x'.repeat(1001)));
  expect(await loadBytes(toLoad(origin))).toEqual({ ok: false, why: 'too_large' });
});

test('stops reading what never ends, and hangs up', async () => {
  const { origin, answer } = await standInReleases();
  const hungUp = Promise.withResolvers<unknown>();
  answer('/it', (it) => {
    hungUp.resolve(once(it, 'close'));
    endless(it);
  });
  expect(await loadBytes(toLoad(origin))).toEqual({ ok: false, why: 'too_large' });
  await hungUp.promise;
});

test('counts what a packed answer unpacks to', async () => {
  const { origin, answer } = await standInReleases();
  const packed = gzipSync('x'.repeat(100_000));
  expect(packed.length).toBeLessThan(1000);
  answer('/it', (it) => it.writeHead(200, { 'content-encoding': 'gzip' }).end(packed));
  expect(await loadBytes(toLoad(origin))).toEqual({ ok: false, why: 'too_large' });
});

test('gives up on one that says nothing', async () => {
  const { origin, answer } = await standInReleases();
  answer('/it', () => {});
  expect(await loadBytes(toLoad(origin, { within: 50 }))).toEqual(unreachable);
});

test('gives up on one that sends a little all the time', async () => {
  const { origin, answer } = await standInReleases();
  answer('/it', endless);
  expect(await loadBytes(toLoad(origin, { within: 100, max: 1e9 }))).toEqual(unreachable);
});

test('ends as soon as it is told to', async () => {
  const { origin, answer } = await standInReleases();
  const stop = new AbortController();
  answer('/it', () => {
    stop.abort();
  });
  expect(await loadBytes(toLoad(origin, { signal: stop.signal }))).toEqual(unreachable);
});

test.each([
  { status: 404, why: 'missing' },
  { status: 403, why: 'unreachable' },
  { status: 500, why: 'unreachable' },
  { status: 206, why: 'unreachable' },
])('takes nothing of an answer with $status', async ({ status, why }) => {
  const { origin, answer } = await standInReleases();
  answer('/it', (it) => it.writeHead(status).end('words'));
  expect(await loadBytes(toLoad(origin))).toEqual({ ok: false, why });
});

test('gives nothing of an answer that is cut off', async () => {
  const { origin, answer } = await standInReleases();
  answer('/it', (it) => {
    it.writeHead(200, { 'content-length': '10' });
    it.write('half', () => {
      it.destroy();
    });
  });
  expect(await loadBytes(toLoad(origin))).toEqual(unreachable);
});

test('gives nothing if nobody is there', async () => {
  expect(await loadBytes(toLoad('http://127.0.0.1:1'))).toEqual(unreachable);
  expect(await loadBytes(toLoad('no address'))).toEqual(unreachable);
});

test('goes where it is sent on the same server, at most five times', async () => {
  const { origin, answer, asked } = await standInReleases();
  for (const at of [1, 2, 3, 4, 5, 6]) answer(`/${String(at)}`, redirectTo(`/${String(at - 1)}`));
  answer('/0', (it) => it.end('here'));
  expect(await loadBytes(toLoad(origin, { url: `${origin}/5` }))).toMatchObject({ ok: true });
  asked.length = 0;
  expect(await loadBytes(toLoad(origin, { url: `${origin}/6` }))).toEqual(unreachable);
  expect(asked).toEqual(['/6', '/5', '/4', '/3', '/2', '/1']);
});

test('does not go to another server without encryption', async () => {
  const [one, other] = await Promise.all([standInReleases(), standInReleases()]);
  one.answer('/it', redirectTo(`${other.origin}/it`));
  other.answer('/it', (it) => it.end('here'));
  expect(await loadBytes(toLoad(one.origin))).toEqual(unreachable);
  expect(other.asked).toEqual([]);
});

test.each(['http://', 'file:///etc/hosts', 'data:,words'])('does not go to %s', async (address) => {
  const { origin, answer } = await standInReleases();
  answer('/it', redirectTo(address));
  expect(await loadBytes(toLoad(origin))).toEqual(unreachable);
});

test('says nothing of this box', async () => {
  const { origin, answer } = await standInReleases();
  const said = Promise.withResolvers<unknown>();
  answer('/it', (it, { headers }) => {
    said.resolve(headers);
    it.end('here');
  });
  await loadBytes(toLoad(origin));
  expect(await said.promise).toEqual({
    host: new URL(origin).host,
    connection: 'keep-alive',
    'user-agent': 'fluxd',
    accept: '*/*',
    'accept-language': '*',
    'sec-fetch-mode': 'cors',
    'accept-encoding': expect.any(String) as unknown,
  });
});
