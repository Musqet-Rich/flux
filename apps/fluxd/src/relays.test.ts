import { expect, test } from 'vitest';

import { tempFolder } from '../test/temp-folder.ts';
import { openBox } from './open-box.ts';
import { relays } from './relays.ts';

// Only which address is picked. Nothing in here connects.

const setTo = (value: unknown): Parameters<typeof relays>[0] => ({
  values: () => [{ body: { name: 'relays', value } }] as never,
});
const local = 'http://127.0.0.1:9';

test('without a setting it is the one in FLUXD_RELAY, and without that the one of Flux', () => {
  const unset = { values: () => [] };
  expect(relays(unset, { FLUXD_RELAY: local })()).toEqual([local]);
  expect(relays(unset, { FLUXD_RELAY: `${local}/` })()).toEqual([local]);
  expect(relays(unset, {})()).toEqual(['https://rc.fluxagent.me']);
  expect(relays(unset, { FLUXD_RELAY: '' })()).toEqual(['https://rc.fluxagent.me']);
});

test('goes by the setting `relays` and by no other', () => {
  const body = { name: 'other', value: ['https://other.example.com'] };
  const store = { values: () => [{ body }] as never };
  expect(relays(store, { FLUXD_RELAY: local })()).toEqual([local]);
});

test('the setting comes first, as it is at that moment', async () => {
  const box = await openBox(await tempFolder());
  const now = relays(box.log.store, { FLUXD_RELAY: local });
  const set = (name: string, value: unknown): void => {
    box.log.store.append([{ kind: 'setting', body: { name, value } }]);
  };
  set('send', 'queue');
  expect(now()).toEqual([local]);
  set('relays', ['https://two.example.com', 'https://one.example.com/']);
  expect(now()).toEqual(['https://two.example.com', 'https://one.example.com']);
  // A trial on one machine stays there.
  const trial = { FLUXD_RELAY: local, FLUXD_RELAY_ONLY: '1' };
  expect(relays(box.log.store, trial)()).toEqual([local]);
  set('relays', null);
  expect(now()).toEqual([local]);
  box.close();
});

const bad = [
  'relay.example.com',
  'http://relay.example.com',
  'https://relay.example.com/flux',
  'https://relay.example.com/?a=b',
  'https://me@relay.example.com',
  'wss://relay.example.com',
  'https://relay.example.com/#',
];

test.each(bad)('%s is no address of a relay, wherever it is given', (address) => {
  expect(() => relays(setTo(null), { FLUXD_RELAY: address })).toThrow('no address of a relay');
  const env = { FLUXD_RELAY: local };
  expect(relays(setTo([address]), env)()).toEqual([local]);
  expect(relays(setTo([address, 'https://a.example.com']), env)()).toEqual([
    'https://a.example.com',
  ]);
});

test('an address that is too long as it is written in the end is left out', () => {
  // Each of these letters takes eight then.
  const long = `https://${'ü.'.repeat(1000)}example`;
  expect(long.length).toBeLessThan(2048);
  const env = { FLUXD_RELAY: local };
  expect(relays(setTo([long]), env)()).toEqual([local]);
  expect(relays(setTo([long, 'https://a.example.com']), env)()).toEqual(['https://a.example.com']);
});
