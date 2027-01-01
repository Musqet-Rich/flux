import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inTime } from './test/beside/in-time.ts';
import { runUntil } from './test/beside/run-until.ts';
import { v2Greet } from './test/beside/v2-greet.ts';
import { v2Line } from './test/beside/v2-line.ts';
import type { Bytes, Channel, V2Protocol } from './test/beside/v2-protocol.ts';
import type { V2Device } from './test/beside/v2-talk.ts';
import { v2Talk } from './test/beside/v2-talk.ts';

// How `beside-v2.test.ts` waits for V2: never for ever, and for the right thing. V2 is not started here.

const never = new Promise<never>(() => {});

await test('a wait that does not end says what for, and the last that was said', async () => {
  const key = 'k'.repeat(43);
  const wait = inTime(() => `one\nhttps://example.com/#${key}`, 10);
  await assert.rejects(wait('V2 answers sessions.list', never), (error: Error) => {
    assert.match(error.message, /0\.01 seconds for this: V2 answers sessions\.list\./u);
    assert.match(error.message, /The last that V2 said:\none\n\(a link\)$/u);
    return true;
  });
  await assert.rejects(inTime(() => '', 10)('it ends', never), /said:\nnothing$/u);
});

await test('one that ends gives what came, or the error itself', async () => {
  const wait = inTime(() => 'one', 60_000);
  assert.equal(await wait('it ends', Promise.resolve(4)), 4);
  const error = new TypeError('refused');
  await assert.rejects(wait('it ends', Promise.reject(error)), error);
});

const env = { PATH: process.env['PATH'] ?? '' };

await test('a program that is never ready is not waited for, and all that it said is told', async (t) => {
  const text =
    "console.error('to one'); console.log('other'); require('node:net').createServer().listen(0, '127.0.0.1');";
  await assert.rejects(runUntil(t, env, ['-e', text], /^ready$/u, 5000), (error: Error) => {
    assert.match(error.message, /5 seconds for this: V2 says/u);
    assert.deepEqual(error.message.split('\n').slice(1).toSorted(), ['other', 'to one']);
    return true;
  });
});

await test('a program that ends before it is ready is an error at once', async (t) => {
  await assert.rejects(runUntil(t, env, ['-e', '0'], /^ready$/u), /V2 ended without saying/u);
});

const [joined, left, nobody] = ['host_joined', 'host_left', 'no_host'].map((type) =>
  JSON.stringify({ type }),
);
const none: Bytes = new Uint8Array();
const answer = new TextEncoder().encode('{"boxEph":"","nonceB":""}');

// Of V2's own, only as much as the greeting asks of it.
const protocol = {
  protocolVersion: 1,
  base64url: { encode: () => '', decode: () => none },
  frame: { kind: { handshake: 1 }, encode: () => none, decode: () => ({ payload: answer }) },
  handshake: {
    generateKeyPair: () => Promise.resolve({ publicKey: none, privateKey: {} }),
    nonce: () => none,
    derive: () => Promise.resolve({}),
  },
  room: { fingerprint: () => Promise.resolve(none) },
  createChannel: () => ({}),
} as unknown as V2Protocol;

// How many hellos it takes, if the relay says the first of these on its own and the others to each hello.
const hellos = async (...says: readonly (readonly unknown[])[]): Promise<number> => {
  const [first = [], ...after] = says;
  const socket = Object.assign(new EventTarget(), { readyState: WebSocket.OPEN, send: () => {} });
  const line = v2Line(socket as unknown as WebSocket);
  const say = (all: readonly unknown[]): void => {
    for (const data of all) socket.dispatchEvent(new MessageEvent('message', { data }));
  };
  let sent = 0;
  socket.send = () => {
    say(after[sent] ?? []);
    sent += 1;
  };
  say(first);
  const keys = { publicKey: none, privateKey: {} as CryptoKey };
  const greeted = v2Greet(protocol, { keys, boxPub: none }, socket as unknown as WebSocket, line);
  await inTime(() => '', 1000)('the greeting', greeted);
  return sent;
};

await test('the greeting ends whenever the daemon joins', async () => {
  const bytes = answer.buffer;
  assert.equal(await hellos([], [bytes]), 1, 'long before');
  // The relay hands on a hello that comes after this, and says nothing more.
  assert.equal(await hellos([joined], [bytes]), 1, 'just before the hello');
  assert.equal(await hellos([], [nobody, joined], [bytes]), 2, 'after the hello');
  assert.equal(
    await hellos([left], [nobody, joined], [bytes]),
    2,
    'and the one before has just left',
  );
});

// A device on a line that gives this in place of the next bytes.
const onLine = (bytes: Promise<Bytes>): V2Device => {
  const channel: Channel = { seal: () => Promise.resolve(none), open: () => Promise.resolve(null) };
  const line = { next: () => bytes, bytes: () => bytes, until: () => never };
  const socket = { send: () => {}, close: () => {} } as unknown as WebSocket;
  return v2Talk(
    socket,
    line,
    channel,
    inTime(() => 'one', 50),
  );
};

await test('a question without an answer ends, and so does an event that does not come', async () => {
  const { ask, hears } = onLine(never);
  await assert.rejects(ask('sessions.list', {}), /for this: V2 answers sessions\.list\./u);
  await assert.rejects(hears('s1', 'turn.ended'), /for this: V2 tells of turn\.ended in s1\./u);
});

await test('once the line is dead, the reason is said and V2 is not waited for', async () => {
  const dead = Promise.withResolvers<Bytes>();
  const { ask, hears } = onLine(dead.promise);
  const before = assert.rejects(ask('sessions.list', {}), /^TypeError: the relay hung up$/u);
  // By then it is asked.
  await Promise.resolve();
  dead.reject(new TypeError('the relay hung up'));
  await before;
  await assert.rejects(ask('sessions.list', {}), /^TypeError: the relay hung up$/u);
  await assert.rejects(hears('s1', 'turn.ended'), /before turn\.ended came: .*the relay hung up$/u);
});
