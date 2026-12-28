import { afterEach, expect, test, vi } from 'vitest';

import type { ChannelMessage } from '../channel-message.ts';
import { channelMessage } from '../channel-message.ts';
import { handshakeVersion } from '../handshake-version.ts';
import { limits } from '../limits.ts';
import { base64url } from './base64url.ts';
import type { Answered, Call, Called, Caller } from './handshake.ts';
import { handshake } from './handshake.ts';
import type { KeyPair } from './key-pair.ts';
import { keyPair } from './key-pair.ts';
import { memberId } from './member-id.ts';
import { pairingProof } from './pairing-proof.ts';
import { utf8 } from './utf8.ts';

type Bytes = Uint8Array<ArrayBuffer>;

const pairs = async (): Promise<{ app: KeyPair; box: KeyPair }> => {
  const [app, box] = await Promise.all([keyPair.make(), keyPair.make()]);
  return { app, box };
};

const called = async (hello: Bytes): Promise<Caller> => {
  const received = await handshake.receive(hello);
  if (received.type !== 'caller') throw new TypeError(received.type);
  return received;
};

const secured = <T extends { type: string }>(result: T): Extract<T, { type: 'secured' }> => {
  const isSecured = (one: T): one is Extract<T, { type: 'secured' }> => one.type === 'secured';
  if (!isSecured(result)) throw new TypeError(result.type);
  return result;
};

const same = (data: Bytes): Bytes => data;

interface Ends {
  call: Call;
  answer: Bytes;
  atApp: Called;
  atBox: Answered;
}

// One handshake, with whoever carries the hellos changing them on the way.
const connect = async (
  { app, box }: { app: KeyPair; box: KeyPair },
  onOpening: (data: Bytes) => Bytes = same,
  onAnswering: (data: Bytes) => Bytes = same,
): Promise<Ends> => {
  const call = await handshake.call(app, box.publicKey);
  const caller = await called(onOpening(call.hello));
  const atBox = secured(await caller.answer(box));
  const { hello } = atBox;
  const atApp = secured(await call.finish(onAnswering(hello)));
  return { call, answer: hello, atApp, atBox };
};

type Pair = Extract<ChannelMessage, { type: 'pair' }>;

const openPair = async ({ channel }: Answered, frame: Bytes): Promise<Pair> => {
  const message = channelMessage(await channel.open(frame));
  if (!message.ok || message.value.type !== 'pair') throw new TypeError('no pair');
  return message.value;
};

// A new member shows itself, and both screens show digits.
const pairUp = async ({
  atApp,
  atBox,
}: Ends): Promise<{ app: string; box: string | undefined }> => {
  const { frame, digits } = await atApp.pair({ secret: 'A'.repeat(22) });
  const { reveal } = await openPair(atBox, frame);
  return { app: digits, box: await atBox.digits(reveal) };
};

const talk = async ({ atApp, atBox }: Ends): Promise<string[]> => [
  await atBox.channel.open(await atApp.channel.seal('from the app')),
  await atApp.channel.open(await atBox.channel.seal('from the box')),
];

const flip = (data: Bytes, at: number): Bytes =>
  data.map((byte, index) => byte ^ Number(index === at));

const spaced = (data: Bytes): Bytes => new Uint8Array([...data, 32]);

const read = (data: Bytes): Record<string, unknown> =>
  JSON.parse(utf8.decode(data) ?? '') as Record<string, unknown>;

afterEach(() => {
  vi.restoreAllMocks();
});

test('two members talk, and both screens show the same digits', async () => {
  const keys = await pairs();
  const ends = await connect(keys);
  const { app, box } = await pairUp(ends);
  expect(app).toMatch(/^\d{6}$/u);
  expect(box).toBe(app);
  expect(await talk(ends)).toEqual(['from the app', 'from the box']);
});

test('the box learns who says it is calling before it answers', async () => {
  const { app, box } = await pairs();
  const { hello } = await handshake.call(app, box.publicKey);
  const { key, id } = await called(hello);
  expect(key).toBe(app.publicKey);
  expect(id).toBe(await memberId.of(app.publicKey));
});

test('every connection has keys and digits of its own', async () => {
  const keys = await pairs();
  const [one, two] = await Promise.all([connect(keys), connect(keys)]);
  expect(one.atBox.digits).not.toBe(two.atBox.digits);
  await expect(two.atBox.channel.open(await one.atApp.channel.seal('hi'))).rejects.toMatchObject({
    code: 'not_genuine',
  });
});

test('nobody gets through under the key of another', async () => {
  const [keys, thief] = await Promise.all([pairs(), keyPair.make()]);
  const pretended = { publicKey: keys.app.publicKey, privateKey: thief.privateKey };
  const { atApp, atBox } = await connect({ ...keys, app: pretended });
  await expect(atBox.channel.open(await atApp.channel.seal('hi'))).rejects.toMatchObject({
    code: 'not_genuine',
  });
});

test('another box cannot pass for the one that was called', async () => {
  const [{ app, box }, other] = await Promise.all([pairs(), keyPair.make()]);
  const call = await handshake.call(app, box.publicKey);
  const answered = secured(await (await called(call.hello)).answer(other));
  const atApp = secured(await call.finish(answered.hello));
  await expect(answered.channel.open(await atApp.channel.seal('hi'))).rejects.toMatchObject({
    code: 'not_genuine',
  });
});

test('a hello that is played again opens nothing', async () => {
  const { app, box } = await pairs();
  const call = await handshake.call(app, box.publicKey);
  const first = secured(await (await called(call.hello)).answer(box));
  const again = secured(await (await called(call.hello)).answer(box));
  const atApp = secured(await call.finish(first.hello));
  await expect(again.channel.open(await atApp.channel.seal('hi'))).rejects.toMatchObject({
    code: 'not_genuine',
  });
});

test('a hello sent back to the one who made it opens nothing', async () => {
  const { app, box } = await pairs();
  const call = await handshake.call(app, box.publicKey);
  const { channel } = secured(await call.finish(call.hello));
  await expect(channel.open(await channel.seal('hi'))).rejects.toMatchObject({
    code: 'not_genuine',
  });
});

// Whether a change to one byte is noticed: a hello that is refused, or a first frame that is.
const outcome = async (
  keys: { app: KeyPair; box: KeyPair },
  changes: 'opening' | 'answering',
  at: number,
) => {
  const change = (data: Bytes): Bytes => flip(data, at);
  try {
    const { atApp, atBox } = await connect(
      keys,
      changes === 'opening' ? change : same,
      changes === 'answering' ? change : same,
    );
    await atBox.channel.open(await atApp.channel.seal('hi'));
    return 'opened';
  } catch {
    return 'noticed';
  }
};

test.each(['opening', 'answering'] as const)(
  'no byte of the %s hello can be changed',
  async (which) => {
    const keys = await pairs();
    const { call, answer } = await connect(keys);
    const { length } = { opening: call.hello, answering: answer }[which];
    expect(length).toBeGreaterThan(80);
    const results = await Promise.all(Array.from({ length }, (_, at) => outcome(keys, which, at)));
    expect(new Set(results)).toEqual(new Set(['noticed']));
  },
);

test('a space added to a hello is noticed, though it reads the same', async () => {
  const keys = await pairs();
  for (const ends of await Promise.all([connect(keys, spaced), connect(keys, same, spaced)])) {
    // eslint-disable-next-line no-await-in-loop
    await expect(pairUp(ends)).rejects.toMatchObject({ code: 'not_genuine' });
  }
});

test('an answer is taken once', async () => {
  const { call, answer } = await connect(await pairs());
  expect(await call.finish(answer)).toEqual({ type: 'bad' });
});

test('an answer tells a stranger nothing about the box', async () => {
  const keys = await pairs();
  const [one, two] = await Promise.all([connect(keys), connect(keys)]);
  const [first, second] = [read(one.answer), read(two.answer)];
  expect(Object.keys(first)).toEqual(['v', 'once', 'nonce']);
  expect(first['once']).not.toBe(second['once']);
  expect(first['nonce']).not.toBe(second['nonce']);
});

test('another version gets our own version back, and nothing else', async () => {
  const { app, box } = await pairs();
  const newer = utf8.encode(JSON.stringify({ v: 4, key: 'x'.repeat(5000) }));
  const received = await handshake.receive(newer);
  expect(received).toMatchObject({ type: 'other_version', v: 4 });
  const { hello } = received as { hello: Bytes };
  expect(read(hello)).toEqual({
    v: handshakeVersion,
    once: expect.any(String),
    nonce: expect.any(String),
  });
  const call = await handshake.call(app, box.publicKey);
  expect(await call.finish(newer)).toEqual({ type: 'other_version', v: 4 });
});

test.each([
  ['nothing', new Uint8Array()],
  ['bytes that are no text', new Uint8Array([0xff])],
  ['no JSON', utf8.encode('hello')],
  ['a leading mark', utf8.encode(`\u{FEFF}{"v":4}`)],
  ['too much', utf8.encode(JSON.stringify({ v: 4, pad: 'x'.repeat(limits.hello) }))],
])('%s is no hello', async (_, data) => {
  const { app, box } = await pairs();
  expect(await handshake.receive(data)).toEqual({ type: 'bad' });
  const call = await handshake.call(app, box.publicKey);
  expect(await call.finish(data)).toEqual({ type: 'bad' });
});

test('a key of low order gets no answer, and none is taken', async () => {
  const { app, box } = await pairs();
  const weak = base64url.encode(new Uint8Array(32));
  const call = await handshake.call({ ...app, publicKey: weak }, box.publicKey);
  expect(await (await called(call.hello)).answer(box)).toEqual({ type: 'bad' });
  const answer = utf8.encode(
    JSON.stringify({ v: 3, once: weak, nonce: base64url.encode(new Uint8Array(16)) }),
  );
  expect(await call.finish(answer)).toEqual({ type: 'bad' });
});

test('a fault of ours is not taken for a bad hello', async () => {
  const { app, box } = await pairs();
  const { hello } = await handshake.call(app, box.publicKey);
  const caller = await called(hello);
  vi.spyOn(crypto.subtle, 'deriveBits').mockRejectedValue(new TypeError('broken'));
  await expect(caller.answer(box)).rejects.toThrow('broken');
});

test('bytes that change after they were handed in change nothing', async () => {
  const { app, box } = await pairs();
  const call = await handshake.call(app, box.publicKey);
  const buffer = call.hello.slice();
  const caller = await called(buffer);
  buffer.fill(0);
  const atBox = secured(await caller.answer(box));
  const { hello } = atBox;
  const finishing = call.finish(hello);
  hello.fill(0);
  const atApp = secured(await finishing);
  expect(await atBox.channel.open(await atApp.channel.seal('hi'))).toBe('hi');
});

test('no one-time key can be copied out', async () => {
  const keys = await pairs();
  const generate = vi.spyOn(crypto.subtle, 'generateKey');
  await connect(keys);
  expect(generate.mock.calls.map(([, copyable]) => copyable)).toEqual([false, false]);
});

test('the pair message shows the link, and what the hello was bound to', async () => {
  const { app, box } = await pairs();
  const { atApp, atBox } = await connect({ app, box });
  const secret = 'A'.repeat(22);
  const { frame } = await atApp.pair({ secret, name: 'Phone', as: 'app' });
  const message = await openPair(atBox, frame);
  expect(message).toMatchObject({ type: 'pair', name: 'Phone', as: 'app' });
  const keys = { secret, member: app.publicKey, box: box.publicKey };
  expect(await pairingProof.fits(message.proof, keys)).toBe(true);
});

test('the box shows nothing for a value that does not fit the hello', async () => {
  const keys = await pairs();
  const [one, two] = await Promise.all([connect(keys), connect(keys)]);
  const { frame } = await one.atApp.pair({ secret: 'A'.repeat(22) });
  const { reveal } = await openPair(one.atBox, frame);
  expect(await one.atBox.digits(reveal)).toBeDefined();
  // The same value on another connection, a wrong one, and none.
  expect(await two.atBox.digits(reveal)).toBeUndefined();
  expect(await one.atBox.digits('A'.repeat(43))).toBeUndefined();
  expect(await one.atBox.digits('')).toBeUndefined();
});

test('an answer brings no digits before the value does', async () => {
  const { atBox, call } = await connect(await pairs());
  const commit = String(read(call.hello)['commit']);
  expect(await atBox.digits(commit)).toBeUndefined();
});

test('a caller binds itself to a new value every time', async () => {
  const { app, box } = await pairs();
  const calls = await Promise.all([
    handshake.call(app, box.publicKey),
    handshake.call(app, box.publicKey),
  ]);
  expect(new Set(calls.map(({ hello }) => read(hello)['commit'])).size).toBe(2);
});

test('the box seals nothing for someone who has only said who it is', async () => {
  const { atApp, atBox } = await connect(await pairs());
  await expect(atBox.channel.seal('members')).rejects.toMatchObject({ code: 'too_early' });
  await atBox.channel.open(await atApp.channel.seal('first'));
  expect(await atApp.channel.open(await atBox.channel.seal('members'))).toBe('members');
});
