import { once } from 'node:events';
import type { ServerResponse } from 'node:http';
import { request } from 'node:http';
import { request as secureRequest } from 'node:https';
import { createServer } from 'node:net';
import { expect, onTestFinished, test, vi } from 'vitest';

import { portOf, pushService, toService } from '../../test/push-service.ts';
import type { PostParts } from './post-push.ts';
import { postPush } from './post-push.ts';

const one = {
  endpoint: 'https://push.example.net/for/one',
  authorization: 'vapid t=a, k=b',
  body: Buffer.from('sealed'),
};
const never = new AbortController().signal;

test('sends one message, and says no more of it than when it is', async () => {
  const service = await pushService();
  expect(await postPush(one, never, toService(service.port))).toEqual({ came: 'sent' });
  const [got] = service.got;
  expect(got).toMatchObject({ method: 'POST', path: '/for/one', body: one.body });
  const { host: _, connection, ...headers } = { ...got?.headers };
  expect(connection).toBe('close');
  expect(headers).toEqual({
    authorization: one.authorization,
    'content-encoding': 'aes128gcm',
    'content-type': 'application/octet-stream',
    'content-length': '6',
    ttl: '43200',
    urgency: 'high',
  });
});

const says =
  (code: number, headers: Record<string, string> = {}) =>
  (answer: ServerResponse): void => {
    answer.writeHead(code, headers).end();
  };

const cutOff = (answer: ServerResponse): void => {
  answer.destroy();
};

test.each([
  ['404', says(404), { came: 'gone' }],
  ['410', says(410), { came: 'gone' }],
  ['400', says(400), { came: 'refused' }],
  ['413', says(413), { came: 'refused' }],
  ['429', says(429), { came: 'later' }],
  ['429 with a time', says(429, { 'Retry-After': '90' }), { came: 'later', after: 90_000 }],
  ['503 with a date', says(503, { 'Retry-After': 'Fri, 1 Jan 2027' }), { came: 'later' }],
  ['500', says(500), { came: 'later' }],
  ['nothing', cutOff, { came: 'later' }],
])('what comes of the answer %s', async (_, answer, outcome) => {
  const service = await pushService();
  service.answer(answer);
  expect(await postPush(one, never, toService(service.port))).toEqual(outcome);
  expect(service.got).toHaveLength(1);
});

test('a service that is not there was not reached', async () => {
  // Nothing listens on a port that was just given back.
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = portOf(server);
  server.close();
  await once(server, 'close');
  expect(await postPush(one, never, toService(port))).toEqual({ came: 'unreached' });
});

test('follows no redirect', async () => {
  const [service, other] = [await pushService(), await pushService()];
  service.answer(says(307, { Location: `http://127.0.0.1:${String(other.port)}/` }));
  expect(await postPush(one, never, toService(service.port))).toEqual({ came: 'refused' });
  expect([service.got.length, other.got.length]).toEqual([1, 0]);
});

test('does not wait for an answer without end', async () => {
  const service = await pushService();
  service.answer((answer) => {
    answer.writeHead(201).write('and so on');
  });
  expect(await postPush(one, never, toService(service.port))).toEqual({ came: 'sent' });
});

test('an answer that changes to another protocol is no answer, and is not waited for', async () => {
  const service = await pushService();
  service.answer((answer) => {
    answer.writeHead(101, { Connection: 'Upgrade', Upgrade: 'other' }).end();
  });
  expect(await postPush(one, never, toService(service.port))).toEqual({ came: 'later' });
});

test('is given up after ten seconds', async () => {
  const service = await pushService();
  service.answer(() => {});
  const time = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(time.signal);
  onTestFinished(() => {
    timeout.mockRestore();
  });
  const outcome = postPush(one, never, toService(service.port));
  await service.until(1);
  time.abort();
  expect(await outcome).toEqual({ came: 'later' });
  expect(timeout).toHaveBeenCalledWith(10_000);
});

test('is given up when fluxd ends', async () => {
  const service = await pushService();
  service.answer(() => {});
  const ended = new AbortController();
  const outcome = postPush(one, ended.signal, toService(service.port));
  await service.until(1);
  ended.abort();
  expect(await outcome).toEqual({ came: 'later' });
});

// As Node does it, but for the port and for TLS, so that it would get there if it were let.
const at =
  (port: number): NonNullable<PostParts['request']> =>
  (url, options, answered) =>
    request(
      url.replace('https:', 'http:').replace('.net', `.net:${String(port)}`),
      options,
      answered,
    );

test('a name that leads to this computer gets nothing', async () => {
  const service = await pushService();
  const outcome = postPush(one, never, {
    request: at(service.port),
    lookup: (_name, _options, found) => {
      found(null, [{ address: '127.0.0.1', family: 4 }]);
    },
  });
  expect(await outcome).toEqual({ came: 'later' });
  // The same way without the guard gets there.
  const { promise, resolve } = Promise.withResolvers<unknown>();
  at(service.port)(
    one.endpoint,
    {
      method: 'POST',
      agent: false,
      lookup: (_name, _options, found) => {
        found(null, [{ address: '127.0.0.1', family: 4 }]);
      },
    },
    (answer) => {
      resolve(answer.statusCode);
      answer.destroy();
    },
  ).end();
  expect(await promise).toBe(201);
  expect(service.got).toHaveLength(1);
});

test('one that took the connection but made it not safe was not reached', async () => {
  const server = createServer((socket) => {
    socket.end('no TLS here');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(() => {
    server.close();
  });
  const outcome = postPush(one, never, {
    request: (url, options, answered) =>
      secureRequest(
        url,
        { ...options, lookup: undefined, host: '127.0.0.1', port: portOf(server) },
        answered,
      ),
  });
  expect(await outcome).toEqual({ came: 'unreached' });
});

test('a service that nothing gets to was not reached', async () => {
  const outcome = postPush(one, never, {
    lookup: (_name, _options, found) => {
      found(new TypeError('no such name'), []);
    },
  });
  expect(await outcome).toEqual({ came: 'unreached' });
});

test('an address on this computer is not even asked', async () => {
  let asked = 0;
  const parts: PostParts = {
    request: (...args) => {
      asked += 1;
      return request(...args);
    },
  };
  const endpoint = 'https://127.0.0.1/for/one';
  expect(await postPush({ ...one, endpoint }, never, parts)).toEqual({ came: 'refused' });
  expect(asked).toBe(0);
});
