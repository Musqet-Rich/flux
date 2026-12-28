import { expect, test } from 'vitest';

import { ids } from '../ids.ts';
import { commitment } from './commitment.ts';
import type { Answered, Called, Caller } from './handshake.ts';
import { handshake } from './handshake.ts';
import type { KeyPair } from './key-pair.ts';
import { keyPair } from './key-pair.ts';
import type { OpenPairing } from './open-pairing.ts';
import { openPairing } from './open-pairing.ts';
import type { Newcomer } from './pairing-proof.ts';

const minute = 60_000;

const clock = (): { now: () => number; set: (time: number) => void } => {
  let time = 1_000_000;
  return {
    now: () => time,
    set: (next) => {
      time = next;
    },
  };
};

const callTo = async (
  box: KeyPair,
): Promise<{
  caller: Caller;
  own: KeyPair;
  finish: (hello: Uint8Array<ArrayBuffer>) => Promise<Called>;
}> => {
  const own = await keyPair.make();
  const call = await handshake.call(own, box.publicKey);
  const caller = await handshake.receive(call.hello);
  if (caller.type !== 'caller') throw new TypeError(caller.type);
  return {
    caller,
    own,
    finish: async (hello) => {
      const called = await call.finish(hello);
      if (called.type !== 'secured') throw new TypeError(called.type);
      return called;
    },
  };
};

interface Ends {
  own: KeyPair;
  atNew: Called;
  atBox: Answered;
}

const connect = async (box: KeyPair, pairing: OpenPairing): Promise<Ends> => {
  const { caller, own, finish } = await callTo(box);
  const atBox = await pairing.answer(caller);
  if (atBox?.type !== 'secured') throw new TypeError('no answer');
  return { own, atNew: await finish(atBox.hello), atBox };
};

// What a new member sends first, as the box reads it, and the digits on its own screen.
const send = async (
  { atNew, atBox }: Ends,
  newcomer: Newcomer,
): Promise<{ text: string; digits: string }> => {
  const { frame, digits } = await atNew.pair(newcomer);
  return { text: await atBox.channel.open(frame), digits };
};

const change = (text: string, fields: object): string =>
  JSON.stringify({ ...(JSON.parse(text) as object), ...fields });

const make = async (now?: () => number): Promise<{ box: KeyPair; pairing: OpenPairing }> => {
  const box = await keyPair.make();
  return { box, pairing: openPairing(box, now) };
};

test('every opening has a new secret that fits a link', async () => {
  const [one, two] = await Promise.all([make(), make()]);
  expect(ids.isSecret(one.pairing.secret)).toBe(true);
  expect(one.pairing.secret).not.toBe(two.pairing.secret);
});

test('whoever has the link is asked about, with the digits of its own screen', async () => {
  const { box, pairing } = await make();
  const ends = await connect(box, pairing);
  const { text, digits } = await send(ends, { secret: pairing.secret, name: 'Phone', as: 'app' });
  expect(pairing.ended()).toBeUndefined();
  expect(await pairing.check(ends.atBox, text)).toEqual({
    key: ends.own.publicKey,
    digits,
    name: 'Phone',
    as: 'app',
  });
  expect(pairing.ended()).toBe('used');
});

test('the link lets one through, and nobody after it', async () => {
  const { box, pairing } = await make();
  const [one, two] = await Promise.all([connect(box, pairing), connect(box, pairing)]);
  const first = await send(one, pairing);
  const second = await send(two, pairing);
  const results = await Promise.all([
    pairing.check(one.atBox, first.text),
    pairing.check(two.atBox, second.text),
  ]);
  expect(results).toMatchObject([{ key: one.own.publicKey }, undefined]);
  expect(await pairing.check(one.atBox, first.text)).toBeUndefined();
  expect(await pairing.answer((await callTo(box)).caller)).toBeUndefined();
});

test.each<[string, (text: string) => string | Promise<string>]>([
  ['a wrong value', (text) => change(text, { reveal: commitment.make() })],
  ['no value', (text) => change(text, { reveal: undefined })],
  ['a value that is none', (text) => change(text, { reveal: '!' })],
  ['a wrong proof', (text) => change(text, { proof: commitment.make() })],
  ['no proof', (text) => change(text, { proof: undefined })],
  ['another message', () => '{"type":"removed"}'],
  ['no message', () => '!'],
])('%s gives no digits, and three of them end it', async (_, broken) => {
  const { box, pairing } = await make();
  const ends = await connect(box, pairing);
  const { text } = await send(ends, pairing);
  const wrong = await broken(text);
  expect(await pairing.check(ends.atBox, wrong)).toBeUndefined();
  expect(await pairing.check(ends.atBox, wrong)).toBeUndefined();
  expect(pairing.ended()).toBeUndefined();
  expect(await pairing.check(ends.atBox, wrong)).toBeUndefined();
  expect(pairing.ended()).toBe('wrong_tries');
  expect(await pairing.check(ends.atBox, text)).toBeUndefined();
});

test('after two wrong tries the right one still counts', async () => {
  const { box, pairing } = await make();
  const ends = await connect(box, pairing);
  const { text } = await send(ends, pairing);
  await pairing.check(ends.atBox, '');
  await pairing.check(ends.atBox, '');
  expect(await pairing.check(ends.atBox, text)).toBeDefined();
});

test('many tries at once are no more than three either', async () => {
  const { box, pairing } = await make();
  const ends = await connect(box, pairing);
  const { text } = await send(ends, pairing);
  const wrong = change(text, { proof: commitment.make() });
  const tries = [wrong, wrong, wrong, text].map((one) => pairing.check(ends.atBox, one));
  expect(await Promise.all(tries)).toEqual([undefined, undefined, undefined, undefined]);
});

test('a value from one connection is refused on another', async () => {
  const { box, pairing } = await make();
  const [one, two] = await Promise.all([connect(box, pairing), connect(box, pairing)]);
  const { text } = await send(one, pairing);
  const { reveal } = JSON.parse(text) as { reveal: string };
  const other = await send(two, pairing);
  expect(await pairing.check(two.atBox, change(other.text, { reveal }))).toBeUndefined();
});

test('a pair message is refused on the connection of another key', async () => {
  const { box, pairing } = await make();
  const [one, two] = await Promise.all([connect(box, pairing), connect(box, pairing)]);
  const { text } = await send(one, pairing);
  expect(await pairing.check(two.atBox, text)).toBeUndefined();
});

test('twenty strangers are answered, whether they send anything or not', async () => {
  const { box, pairing } = await make();
  const { caller } = await callTo(box);
  const answers = await Promise.all(Array.from({ length: 20 }, () => pairing.answer(caller)));
  expect(answers.map((one) => one?.type)).toEqual(Array.from({ length: 20 }, () => 'secured'));
  expect(pairing.ended()).toBeUndefined();
  expect(await pairing.answer(caller)).toBeUndefined();
  expect(pairing.ended()).toBe('too_many_connections');
});

test('the twentieth can still pair', async () => {
  const { box, pairing } = await make();
  const { caller } = await callTo(box);
  await Promise.all(Array.from({ length: 19 }, () => pairing.answer(caller)));
  const ends = await connect(box, pairing);
  const { text } = await send(ends, pairing);
  expect(await pairing.check(ends.atBox, text)).toBeDefined();
});

test.each([
  ['just before ten minutes', 10 * minute - 1, undefined],
  ['at ten minutes', 10 * minute, 'too_late'],
  ['on a clock that was put back', -1, 'too_late'],
])('%s', async (_, after, end) => {
  const { now, set } = clock();
  const { box, pairing } = await make(now);
  const ends = await connect(box, pairing);
  const { text } = await send(ends, pairing);
  set(now() + after);
  expect(pairing.ended()).toBe(end);
  const candidate = await pairing.check(ends.atBox, text);
  expect(candidate === undefined).toBe(end !== undefined);
});
