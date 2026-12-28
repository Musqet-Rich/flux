import { afterEach, expect, test, vi } from 'vitest';

import { limits } from '../limits.ts';
import { compression } from './compression.ts';
import { sealedFrame } from './sealed-frame.ts';
import type { ChannelKeys, SecureChannel } from './secure-channel.ts';
import { secureChannel } from './secure-channel.ts';
import { utf8 } from './utf8.ts';

type Bytes = Uint8Array<ArrayBuffer>;

const makeKey = (): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);

const makeEnds = async (most?: bigint): Promise<{ keys: ChannelKeys; ends: SecureChannel[] }> => {
  const [send, receive] = await Promise.all([makeKey(), makeKey()]);
  const rest = most === undefined ? {} : { most };
  const ends = [
    secureChannel({ keys: { send, receive }, waits: false, ...rest }),
    secureChannel({ keys: { send: receive, receive: send }, waits: false, ...rest }),
  ];
  return { keys: { send, receive }, ends };
};

const makePair = async (most?: bigint): Promise<{ one: SecureChannel; two: SecureChannel }> => {
  const { ends } = await makeEnds(most);
  const [one, two] = ends;
  if (one === undefined || two === undefined) throw new TypeError('no pair');
  return { one, two };
};

// A frame that is genuine, whatever is in it.
const forge = async (key: CryptoKey, deflated: boolean, body: Bytes): Promise<Bytes> => {
  const additionalData = sealedFrame.header(deflated, 0n);
  const algorithm = { name: 'AES-GCM', iv: sealedFrame.nonce(0n), additionalData };
  const sealed = await crypto.subtle.encrypt(algorithm, key, body);
  return sealedFrame.write(additionalData, new Uint8Array(sealed));
};

const flip = (frame: Bytes, at: number): Bytes =>
  frame.map((byte, index) => byte ^ Number(index === at));

const sealed = async (message: string): Promise<Bytes> => {
  const { one } = await makePair();
  return one.seal(message);
};

// Text that does not get smaller.
const noise = (length: number): string => {
  const bytes = new Uint8Array(length);
  for (let at = 0; at < length; at += 65_536)
    crypto.getRandomValues(bytes.subarray(at, at + 65_536));
  return new TextDecoder('latin1').decode(bytes.map((byte) => 32 + (byte % 95)));
};

afterEach(() => {
  vi.restoreAllMocks();
});

test('carries messages both ways', async () => {
  const { one, two } = await makePair();
  expect(await two.open(await one.seal('to two'))).toBe('to two');
  expect(await one.open(await two.seal('to one'))).toBe('to one');
  expect(await two.open(await one.seal(''))).toBe('');
});

test('many at once come out in order', async () => {
  const { one, two } = await makePair();
  const messages = Array.from({ length: 20 }, (_, at) => `${at} `.repeat((at % 3) * 1000 + 1));
  const arrived: Bytes[] = [];
  await Promise.all(
    messages.map(async (message) => {
      arrived.push(await one.seal(message));
    }),
  );
  expect(await Promise.all(arrived.map((frame) => two.open(frame)))).toEqual(messages);
});

test('a long message is packed, unless that makes it longer', async () => {
  const { one, two } = await makePair();
  const small = await one.seal('a'.repeat(1024));
  const long = await one.seal('a'.repeat(1025));
  const wild = noise(5000);
  const kept = await one.seal(wild);
  expect([small[0], long[0]]).toEqual([1, 2]);
  expect(long.length).toBeLessThan(100);
  expect(await two.open(small)).toHaveLength(1024);
  expect(await two.open(long)).toBe('a'.repeat(1025));
  expect(await two.open(kept)).toBe(wild);
});

test('random bytes as text are sent as they are', async () => {
  vi.spyOn(compression, 'deflate').mockImplementation((data) => Promise.resolve(data));
  const { one, two } = await makePair();
  const frame = await one.seal('b'.repeat(2000));
  expect(frame[0]).toBe(1);
  expect(await two.open(frame)).toBe('b'.repeat(2000));
});

test('a frame left out closes the channel, both ways and for good', async () => {
  const { one, two } = await makePair();
  const [first, , third] = await Promise.all([one.seal('1'), one.seal('2'), one.seal('3')]);
  expect(await two.open(first)).toBe('1');
  await expect(two.open(third)).rejects.toMatchObject({ code: 'out_of_order' });
  await expect(two.open(await one.seal('4'))).rejects.toMatchObject({ code: 'closed' });
  await expect(two.seal('5')).rejects.toMatchObject({ code: 'closed' });
});

test('a repeated frame closes the channel', async () => {
  const { one, two } = await makePair();
  const frame = await one.seal('1');
  await two.open(frame);
  await expect(two.open(frame)).rejects.toMatchObject({ code: 'out_of_order' });
  await expect(two.open(await one.seal('2'))).rejects.toMatchObject({ code: 'closed' });
});

test('two frames that change places close the channel', async () => {
  const { one, two } = await makePair();
  const [first, second] = await Promise.all([one.seal('1'), one.seal('2')]);
  const results = await Promise.allSettled([two.open(second), two.open(first)]);
  expect(results).toMatchObject([
    { reason: { code: 'out_of_order' } },
    { reason: { code: 'closed' } },
  ]);
});

test('a frame does not open at the side that sealed it', async () => {
  const { one } = await makePair();
  await expect(one.open(await one.seal('1'))).rejects.toMatchObject({ code: 'not_genuine' });
});

test('a frame of another channel does not open', async () => {
  const [here, there] = await Promise.all([makePair(), makePair()]);
  await expect(here.two.open(await there.one.seal('1'))).rejects.toMatchObject({
    code: 'not_genuine',
  });
});

test('no bit of a frame can be changed', async () => {
  const { length } = await sealed('hi');
  expect(length).toBe(27);
  const tries = Array.from({ length }, async (_, at) => {
    const { one, two } = await makePair();
    return two.open(flip(await one.seal('hi'), at));
  });
  const results = await Promise.allSettled(tries);
  expect(results.filter(({ status }) => status === 'fulfilled')).toEqual([]);
});

test('the kind of a frame cannot be changed to the other one', async () => {
  const { one, two } = await makePair();
  const frame = await one.seal('hi');
  frame[0] = 2;
  await expect(two.open(frame)).rejects.toMatchObject({ code: 'not_genuine' });
});

test('what is no frame closes the channel', async () => {
  const { one, two } = await makePair();
  await expect(two.open(new Uint8Array(3))).rejects.toMatchObject({ code: 'bad_frame' });
  await expect(two.open(await one.seal('1'))).rejects.toMatchObject({ code: 'closed' });
});

test('a genuine frame with bytes that are no text closes the channel', async () => {
  const { keys, ends } = await makeEnds();
  const frame = await forge(keys.send, false, new Uint8Array([0xff]));
  await expect(ends[1]?.open(frame)).rejects.toMatchObject({ code: 'bad_frame' });
  await expect(ends[1]?.seal('')).rejects.toMatchObject({ code: 'closed' });
});

test('a genuine frame that unpacks to too much closes the channel', async () => {
  const { keys, ends } = await makeEnds();
  const bomb = await compression.deflate(new Uint8Array(limits.message + 1).fill(65));
  await expect(ends[1]?.open(await forge(keys.send, true, bomb))).rejects.toMatchObject({
    code: 'too_long',
  });
  await expect(ends[1]?.seal('')).rejects.toMatchObject({ code: 'closed' });
});

test('a message may be as long as the limit, and one above it does no harm', async () => {
  const { one, two } = await makePair();
  // Two bytes each, so it is the bytes that count.
  const longest = 'é'.repeat(limits.message / 2);
  await expect(one.seal(`${longest}a`)).rejects.toMatchObject({ code: 'too_long' });
  expect(await two.open(await one.seal(longest))).toBe(longest);
});

test('a frame stays within its limit when a message cannot be packed', async () => {
  vi.spyOn(compression, 'deflate').mockImplementation((data) => Promise.resolve(data));
  const { one, two } = await makePair();
  const room = limits.frame - sealedFrame.overhead;
  await expect(one.seal('a'.repeat(room + 1))).rejects.toMatchObject({ code: 'too_long' });
  const frame = await one.seal('a'.repeat(room));
  expect(frame).toHaveLength(limits.frame);
  expect(await two.open(frame)).toHaveLength(room);
});

test('a channel ends before a counter could be used again', async () => {
  const { one, two } = await makePair(2n);
  await two.open(await one.seal('1'));
  await two.open(await one.seal('2'));
  await expect(one.seal('3')).rejects.toMatchObject({ code: 'used_up' });
  await expect(one.seal('4')).rejects.toMatchObject({ code: 'closed' });
});

test('the side that receives ends there too', async () => {
  const { keys } = await makeEnds();
  const sender = secureChannel({ keys, waits: false });
  const turned = { send: keys.receive, receive: keys.send };
  const receiver = secureChannel({ keys: turned, waits: false, most: 1n });
  await receiver.open(await sender.seal('1'));
  await expect(receiver.open(await sender.seal('2'))).rejects.toMatchObject({ code: 'used_up' });
});

test('a failed encryption never gives its counter to another message', async () => {
  const { one } = await makePair();
  vi.spyOn(crypto.subtle, 'encrypt').mockRejectedValueOnce(new TypeError('broken'));
  const results = await Promise.allSettled([one.seal('1'), one.seal('2')]);
  expect(results).toMatchObject([
    { reason: { message: 'broken' } },
    { reason: { code: 'closed' } },
  ]);
});

test('nothing goes in or out once it is closed, not even what was under way', async () => {
  const { one, two } = await makePair();
  const frame = await one.seal('1');
  const underWay = Promise.allSettled([two.open(frame), two.seal('2')]);
  two.close();
  expect(await underWay).toMatchObject([
    { reason: { code: 'closed' } },
    { reason: { code: 'closed' } },
  ]);
});

test('a message that is being opened when the channel closes is not handed on', async () => {
  const { one, two } = await makePair();
  const frame = await one.seal('1');
  const real = crypto.subtle.decrypt.bind(crypto.subtle);
  vi.spyOn(crypto.subtle, 'decrypt').mockImplementation((...given) => {
    two.close();
    return real(...given);
  });
  await expect(two.open(frame)).rejects.toMatchObject({ code: 'closed' });
});

test('a message that is being packed when the channel closes is not sealed', async () => {
  const { one } = await makePair();
  vi.spyOn(compression, 'deflate').mockImplementation((data) => {
    one.close();
    return Promise.resolve(data);
  });
  await expect(one.seal('a'.repeat(2000))).rejects.toMatchObject({ code: 'closed' });
});

test('takes its text strictly', async () => {
  const { keys, ends } = await makeEnds();
  const marked = '\u{FEFF}{}';
  const frame = await forge(keys.send, false, utf8.encode(marked));
  expect(await ends[1]?.open(frame)).toBe(marked);
});

test('a side that has to wait seals nothing before it has heard from the other', async () => {
  const { keys } = await makeEnds();
  const caller = secureChannel({ keys, waits: false });
  const turned = { send: keys.receive, receive: keys.send };
  const box = secureChannel({ keys: turned, waits: true });
  await expect(box.seal('early')).rejects.toMatchObject({ code: 'too_early' });
  expect(await box.open(await caller.seal('first'))).toBe('first');
  // The refused one did not use up a counter.
  expect(await caller.open(await box.seal('answer'))).toBe('answer');
});

test('nothing is sealed while a false first frame is being opened', async () => {
  const [{ keys }, stranger] = await Promise.all([makeEnds(), makePair()]);
  const box = secureChannel({ keys, waits: true });
  const frame = await stranger.one.seal('hi');
  expect(await Promise.allSettled([box.open(frame), box.seal('members')])).toMatchObject([
    { reason: { code: 'not_genuine' } },
    { reason: { code: 'too_early' } },
  ]);
});

test('a frame that does not open is not heard', async () => {
  const [{ keys }, stranger] = await Promise.all([makeEnds(), makePair()]);
  const box = secureChannel({ keys, waits: true });
  await expect(box.open(await stranger.one.seal('hi'))).rejects.toMatchObject({
    code: 'not_genuine',
  });
  await expect(box.seal('answer')).rejects.toMatchObject({ code: 'closed' });
});
