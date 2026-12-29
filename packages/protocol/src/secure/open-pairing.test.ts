import { expect, test, vi } from 'vitest';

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

test('it says until when somebody can come', async () => {
  const { now, set } = clock();
  const { box, pairing } = await make(now);
  expect(pairing.until).toBe(now() + 10 * minute);
  const { caller } = await callTo(box);
  set(pairing.until - 1);
  expect(await pairing.answer(caller)).toBeDefined();
  set(pairing.until);
  expect(await pairing.answer(caller)).toBeUndefined();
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
  // Either may be the first to be read.
  expect(results.filter((found) => found !== undefined)).toHaveLength(1);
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

test('connections held over from pairings that ended are refused by the next', async () => {
  const box = await keyPair.make();
  const { caller } = await callTo(box);
  const old = await Promise.all(
    [1, 2, 3].map(async () => {
      const pairing = openPairing(box);
      const held = await Promise.all([connect(box, pairing), connect(box, pairing)]);
      await Promise.all(Array.from({ length: 19 }, () => pairing.answer(caller)));
      expect(pairing.ended()).toBe('too_many_connections');
      return held;
    }),
  );
  const pairing = openPairing(box);
  for (const ends of old.flat()) {
    // eslint-disable-next-line no-await-in-loop
    const { text } = await send(ends, pairing);
    // eslint-disable-next-line no-await-in-loop
    expect(await pairing.check(ends.atBox, text)).toBeUndefined();
  }
  // They have not used up its tries either.
  const ends = await connect(box, pairing);
  const { text } = await send(ends, pairing);
  expect(await pairing.check(ends.atBox, text)).toBeDefined();
});

test('a connection that was answered past the pairing is refused', async () => {
  const { box, pairing } = await make();
  const ends = await connect(box, { ...pairing, answer: (caller) => caller.answer(box) });
  const { text } = await send(ends, pairing);
  expect(await pairing.check(ends.atBox, text)).toBeUndefined();
  expect(pairing.ended()).toBeUndefined();
});

test('the first reason for the end stays', async () => {
  const { now, set } = clock();
  const { box, pairing } = await make(now);
  const ends = await connect(box, pairing);
  const { caller } = await callTo(box);
  const knock = () => Promise.all(Array.from({ length: 21 }, () => pairing.answer(caller)));
  const start = now();
  await Promise.all(Array.from({ length: 19 }, () => pairing.answer(caller)));
  // Nobody has looked at the time before the one that is too many comes.
  set(start + 10 * minute);
  await knock();
  expect(pairing.ended()).toBe('too_late');
  set(start);
  await pairing.check(ends.atBox, '');
  expect(pairing.ended()).toBe('too_late');
});

test.each([
  { end: 'wrong_tries', first: 'try' },
  { end: 'too_many_connections', first: 'knock' },
  { end: 'used', first: 'pair' },
] as const)('$end stays so too', async ({ end, first }) => {
  const { now, set } = clock();
  const { box, pairing } = await make(now);
  const ends = await connect(box, pairing);
  const { text } = await send(ends, pairing);
  const { caller } = await callTo(box);
  const steps = {
    knock: () => Promise.all(Array.from({ length: 21 }, () => pairing.answer(caller))),
    try: () => Promise.all([1, 2, 3].map(() => pairing.check(ends.atBox, ''))),
    pair: () => pairing.check(ends.atBox, text),
  };
  await steps[first]();
  await steps.try();
  await steps.knock();
  set(now() + 10 * minute);
  expect(pairing.ended()).toBe(end);
});

test('a fourth try is refused while three are looked at, and a late one changes no reason', async () => {
  const { box, pairing } = await make();
  const [one, two] = await Promise.all([connect(box, pairing), connect(box, pairing)]);
  const [slow, right] = await Promise.all([send(one, pairing), send(two, pairing)]);
  const { promise, resolve } = Promise.withResolvers<string>();
  vi.spyOn(one.atBox, 'digits').mockReturnValue(promise);
  const wrong = change(slow.text, { proof: commitment.make() });
  const three = [1, 2, 3].map(() => pairing.check(one.atBox, wrong));
  expect(await pairing.check(two.atBox, right.text)).toBeUndefined();
  const { caller } = await callTo(box);
  await Promise.all(Array.from({ length: 19 }, () => pairing.answer(caller)));
  resolve('000000');
  expect(await Promise.all(three)).toEqual([undefined, undefined, undefined]);
  expect(pairing.ended()).toBe('too_many_connections');
});

test.each(['too_many_connections', 'too_late'] as const)(
  'what is under way when a pairing ends as %s comes to nothing',
  async (end) => {
    const { now, set } = clock();
    const { box, pairing } = await make(now);
    const ends = await connect(box, pairing);
    const { text } = await send(ends, pairing);
    const { caller } = await callTo(box);
    const underWay = [pairing.check(ends.atBox, text), pairing.answer(caller)];
    const finish = {
      too_many_connections: () =>
        Promise.all(Array.from({ length: 19 }, () => pairing.answer(caller))),
      too_late: () => {
        set(now() + 10 * minute);
      },
    };
    await finish[end]();
    expect(await Promise.all(underWay)).toEqual([undefined, undefined]);
    expect(pairing.ended()).toBe(end);
  },
);

test('wrong tries that come too late are not the reason', async () => {
  const { now, set } = clock();
  const { box, pairing } = await make(now);
  const ends = await connect(box, pairing);
  set(now() + 10 * minute);
  await Promise.all([1, 2, 3].map(() => pairing.check(ends.atBox, '')));
  expect(pairing.ended()).toBe('too_late');
});

test('two wrong tries do not end it while a right one is looked at', async () => {
  const { box, pairing } = await make();
  const ends = await connect(box, pairing);
  const { text } = await send(ends, pairing);
  const tries = ['', '', text].map((one) => pairing.check(ends.atBox, one));
  expect(await Promise.all(tries)).toMatchObject([
    undefined,
    undefined,
    { key: ends.own.publicKey },
  ]);
});

test.each([
  ['just before ten minutes', 10 * minute - 1, 'used'],
  ['at ten minutes', 10 * minute, 'too_late'],
  ['on a clock that was put back', -1, 'too_late'],
])('%s', async (_, after, end) => {
  const { now, set } = clock();
  const { box, pairing } = await make(now);
  const ends = await connect(box, pairing);
  const { text } = await send(ends, pairing);
  set(now() + after);
  // Nobody has asked whether it has ended.
  const candidate = await pairing.check(ends.atBox, text);
  expect(candidate !== undefined).toBe(end === 'used');
  expect(pairing.ended()).toBe(end);
});
