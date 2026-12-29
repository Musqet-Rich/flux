import { memberId } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { hello, listen } from '../../test/line-world.ts';
import { beginPairing } from '../../test/begin-pairing.ts';
import { keyOn, paired } from '../../test/paired.ts';
import { pairingAt, pairingWorld } from '../../test/pairing-world.ts';
import { KeepError } from '../line/keep-error.ts';
import { relaySeam } from '../line/relay-seam.ts';
import { Pairing } from './pairing.ts';

// The app's side of 3-security, 3.1.

const start = 1_800_000_000_000;

beforeEach(() => {
  vi.useFakeTimers({
    now: start,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test('the digits are those of the box, and once let in the app connects with the same key', async () => {
  const made = await pairingWorld();
  const { box, shelf, approve } = made;
  const pairing = beginPairing(made);
  expect(pairing.now()).toEqual({ is: 'connecting' });
  const { digits } = await pairingAt(pairing, 'digits');
  await box.end.got.count(1);
  const { candidate } = box.end;
  expect(candidate).toMatchObject({ digits, name: 'Firefox on Linux', as: 'app' });
  expect(digits).toMatch(/^\d{6}$/u);
  expect(shelf.value).toBeUndefined();

  await approve();
  const { home } = await pairingAt(pairing, 'joined');
  expect(home.own.pair.publicKey).toBe(candidate?.key);
  expect(home.members.now().map(({ name }) => name)).toEqual([undefined, 'Firefox on Linux']);
  expect(await keyOn(shelf)).toBe(candidate?.key);

  expect(box.end.isOver).toBe(true);

  const line = relaySeam(home).open(listen());
  line.send(hello);
  const [, second] = await box.calls.count(2);
  await second?.got.wait(({ type }) => type === 'hello');
  expect(second?.caller).toBe(home.id);
});

test('the digits show only once `pair` has gone out', async () => {
  const made = await pairingWorld();
  const sent: number[] = [];
  made.relay.toBox = (data, pass) => {
    sent.push(data.length);
    pass(data);
  };
  const seen: number[] = [];
  const pairing = beginPairing(made);
  pairing.watch(() => {
    seen.push(sent.length);
  });
  await pairingAt(pairing, 'digits');
  // The hello, and then `pair`.
  expect(seen).toEqual([2]);
});

test('every link has a key of its own, and a new one takes the place of the old one', async () => {
  const made = await paired();
  const refused = beginPairing(made);
  await pairingAt(refused, 'digits');
  await made.box.end.got.count(1);
  const second = made.box.end.candidate?.key;
  made.box.end.end();
  await pairingAt(refused, 'ended');

  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  await made.approve();
  const { home } = await pairingAt(pairing, 'joined');
  const third = home.own.pair.publicKey;
  expect(new Set([made.key, second, third]).size).toBe(3);
  expect(await keyOn(made.shelf)).toBe(third);
});

test('the operator has time, as long as the box says that it is there', async () => {
  const made = await pairingWorld();
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  const { end } = made.box;
  await end.got.count(1);
  for (let round = 1; round <= 12; round += 1) {
    vi.setSystemTime(start + round * 50_000);
    void end.say({ type: 'wait' });
    // The app answers, as it has said nothing for a while.
    // eslint-disable-next-line no-await-in-loop -- one after the other is what this is about
    await end.got.count(1 + round);
  }
  expect(pairing.now().is).toBe('digits');
  // Nothing but signs of life: it is no member, so it brings no list.
  expect(new Set(end.got.all.map(({ type }) => type))).toEqual(new Set(['pair', 'unknown']));
  await vi.advanceTimersByTimeAsync(80_000);
  expect(pairing.now()).toEqual({ is: 'ended', why: 'not_let_in' });
});

test('a browser that cannot keep the key says so before anybody is asked', async () => {
  const made = await pairingWorld();
  const { trial } = made;
  trial.read = () => Promise.resolve(null);
  const pairing = beginPairing(made);
  const { error } = await pairingAt(pairing, 'cannot');
  expect(error.code).toBe('loses_key');
  expect(made.relay.sockets.all).toEqual([]);
  expect(trial.value).toBeUndefined();
});

test('a browser that loses keys as Safari does is paired all the same', async () => {
  const made = await pairingWorld();
  const { shelf, trial, box, approve } = made;
  shelf.losesKeys = true;
  trial.losesKeys = true;
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  await approve();
  await pairingAt(pairing, 'joined');
  expect(await keyOn(shelf)).toBe(box.calls.all[0]?.candidate?.key);
  expect(trial.value).toBeUndefined();
});

test('nothing of the trial is left', async () => {
  const { trial } = await paired();
  expect(trial.changes).toBe(2);
  expect(trial.value).toBeUndefined();
});

test('a key that cannot be kept in the end is said, and one that cannot be read is replaced', async () => {
  const made = await pairingWorld();
  made.shelf.value = 'not what was kept';
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  made.shelf.change = () => Promise.reject(new KeepError('no_storage'));
  await made.approve();
  const { error } = await pairingAt(pairing, 'cannot');
  expect(error.code).toBe('no_storage');
});

test('once closed it is over, whatever comes', async () => {
  const made = await pairingWorld();
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  const { end } = made.box;
  pairing.close();
  expect(end.isOver).toBe(true);
  expect(pairing.now().is).toBe('digits');

  const never = new Pairing({ ...made, link: made.link(), name: '' });
  never.close();
  never.start();
  expect(never.now().is).toBe('asking');
});

test('no key, secret or digit is in a log, or in what is kept', async () => {
  const said: unknown[] = [];
  for (const way of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, way).mockImplementation((...all: unknown[]) => {
      said.push(all);
    });
  }
  const made = await pairingWorld();
  const link = made.link();
  const onTrial: unknown[] = [];
  const { change } = made.trial;
  made.trial.change = async (next) => {
    const kept = await change(next);
    onTrial.push(kept);
    return kept;
  };
  const pairing = beginPairing(made, { link });
  const { digits } = await pairingAt(pairing, 'digits');
  await made.approve();
  await pairingAt(pairing, 'joined');
  expect(said).toEqual([]);
  const kept = JSON.stringify([made.shelf.value, onTrial]);
  expect(kept).toContain(link.key);
  expect(kept).not.toContain(link.secret);
  expect(kept).not.toContain(digits);
  expect(made.shelf.value).toMatchObject({ pair: { privateKey: { extractable: false } } });
});

test.each([
  ['would call the box', (kept: unknown) => kept, 2],
  // Both ways of keeping it are tried.
  ['could not keep the key', () => null, 8],
])('closed before it %s, it does not', async (_, given, changes) => {
  const made = await pairingWorld();
  const { read } = made.trial;
  made.trial.read = async () => given(await read());
  const pairing = beginPairing(made);
  pairing.close();
  await vi.waitFor(() => {
    expect(made.trial.changes).toBe(changes);
  });
  // As long as the pairing takes for its next step, and more.
  await memberId.of(made.box.pair.publicKey);
  await memberId.of(made.box.pair.publicKey);
  expect(pairing.now()).toEqual({ is: 'connecting' });
  expect(made.relay.sockets.all).toEqual([]);
});
