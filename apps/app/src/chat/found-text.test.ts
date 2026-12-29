import type { FoundSignIn } from '@flux/protocol';
import { expect, test } from 'vitest';

import { boxValues } from '../../test/box-values.ts';
import { box } from '../../test/hand-line.ts';
import { foundText } from './found-text.ts';

const id = 'found-found-found-found-found-found-found-1';
const key: FoundSignIn = {
  id,
  name: 'ANTHROPIC_API_KEY',
  place: 'environment',
  from: 'environment',
};
const address = { origin: 'https://gateway.invalid', hasPath: true, hash: 'A'.repeat(43) };
const base = {
  ...key,
  name: 'ANTHROPIC_BASE_URL',
  from: 'repo',
  place: 'shop/.claude/settings.json',
};
const textOf = (found: FoundSignIn, ...all: [string, object][]) =>
  foundText(found, boxValues(...all), box, 'attic');
const setting = `box/${box}/sign-in/${id}`;

test('a key: what, where, who pays, how far it reaches, and both answers', () => {
  const about = { name: key.name, place: 'environment', from: 'environment' };
  expect(textOf(key)).toEqual({
    setting,
    seen: null,
    title: 'ANTHROPIC_API_KEY',
    where: ['Found in the environment that fluxd runs in.'],
    pays: 'It costs per use.',
    costs: true,
    reach: ['Your answer holds for every session on attic.'],
    use: { answer: 'use', ...about },
    leave: { answer: 'picked', ...about },
  });
});

test('an address: where the sign-in would go, and the answer names it', () => {
  const text = textOf({ ...base, address });
  expect(text.where).toEqual([
    'Found in shop/.claude/settings.json.',
    'Your messages, and the sign-in that pays for them, would go to https://gateway.invalid and a path.',
  ]);
  expect([text.pays, text.costs]).toEqual(['The account of this box still pays.', false]);
  expect(text.reach).toEqual(['Your answer holds for every session in this repo on attic.']);
  expect(text.use?.address).toEqual(address);
  expect(text.leave?.address).toEqual(address);
});

test.each([
  ['no origin', { ...address, origin: null, hash: null }, 'an address that is not shown.'],
  ['a hash but no origin', { ...address, origin: null }, 'an address that is not shown.'],
  ['more in it than may be shown', { ...address, hash: null }, 'https://gateway.invalid'],
])('an address with %s cannot be agreed to', (_name, given, text) => {
  const said = textOf({ ...base, address: given });
  expect(said.where.join(' ')).toContain(text);
  expect(said.where.at(-1)).toContain('You cannot agree to this address');
  expect(said.use).toBeUndefined();
  expect(said.leave).toEqual({
    answer: 'picked',
    name: base.name,
    place: base.place,
    from: 'repo',
  });
});

test.each([
  ['managed', 'have it removed there'],
  ['from_later', 'does not know how far your answer reaches'],
])('of what is %s nobody can say no', (from, text) => {
  const said = textOf({ ...key, from });
  expect(said.reach[0]).toContain(text);
  expect(said.use?.answer).toBe('use');
  expect(said.leave).toBeUndefined();
});

test('a name that is not known: that nobody can say who pays', () => {
  const said = textOf({ ...key, name: 'ANTHROPIC_AUTH_TOKEN' });
  expect([said.pays, said.costs]).toEqual(['This app does not know who pays for it.', true]);
});

test('the answer from before is said, and is the one that a new one replaces', () => {
  const value = { answer: 'picked', name: key.name, place: key.place, from: key.from };
  const said = textOf(key, ['setting', { name: setting, value }]);
  expect(said.reach.at(-1)).toBe('Your last answer: no.');
  expect(said.seen).toEqual(expect.any(Number));
});

test.each([
  ['was refused', { signedIn: false }, 'it was refused since then'],
  ['ran out', { signedIn: true, outUntil: 5 }, 'it was used up since then'],
  ['is in use', { signedIn: true, outUntil: null }, 'Your last answer: yes.'],
])('something agreed to that %s is asked about with that', (_name, more, text) => {
  const value = { answer: 'use', name: key.name, place: key.place, from: key.from };
  const yes: [string, object] = ['setting', { name: setting, value }];
  const state: [string, object] = [
    'account.state',
    { account: `${box}.${id}`, readAt: 1, ...more },
  ];
  expect(textOf(key, yes, state).reach.at(-1)).toContain(text);
  // A yes after that is a new one.
  expect(textOf(key, state, yes).reach.at(-1)).toBe('Your last answer: yes.');
});
