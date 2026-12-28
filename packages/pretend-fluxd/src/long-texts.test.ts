import type { CommandResult } from '@flux/protocol';
import { expect, test } from 'vitest';

import { first, TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const director = `${network.harbour}-director`;

const say = (app: TestApp, text: string, mode = 'steer'): string =>
  app.command(director, 'session.send', { message: { text }, mode });

const results = (app: TestApp, id: string): CommandResult[] =>
  app.bodies('command.result').filter((one) => one.id === id);

// The pieces of a long text, a letter for each byte.
const piecesOf = (app: TestApp, id: string, from = 0): string[] => {
  const { data, size } = app.ask('detail.get', { sort: 'text', id, from });
  const piece = atob(data.replaceAll('-', '+').replaceAll('_', '/'));
  const next = from + piece.length;
  return next < size ? [piece, ...piecesOf(app, id, next)] : [piece];
};

const textOf = (pieces: readonly string[]): string =>
  new TextDecoder().decode(Uint8Array.from(pieces.join(''), (one) => one.codePointAt(0) ?? 0));

test('a text too long for an entry is cut, and the whole of it is there piece by piece', () => {
  const app = new TestApp();
  const text = `${'a "quoted" word \u{1F33B} '.repeat(15_000)}the end`;
  const id = say(app, text);
  const message = first(app.bodies('msg.user').filter((one) => one.id === id));
  expect(text.startsWith(message.text)).toBe(true);
  expect(message.text.isWellFormed()).toBe(true);
  const pieces = piecesOf(app, String(message.whole));
  expect(pieces.length).toBeGreaterThan(2);
  expect(textOf(pieces)).toBe(text);

  const args = { message: { text }, title: 'New', agent: 'claude' };
  const open = app.command(network.harbour, 'session.open', args);
  expect(results(app, open)).toMatchObject([{ state: 'done' }]);
  const waiting = say(app, 'Short', 'queue');
  app.command(director, 'queue.edit', { message: waiting, edited: { text } });
  expect(app.bodies('queue').at(-1)?.message?.whole).toBeTypeOf('string');
});

test('one that does not fit in the log at all is refused, and stops nothing', () => {
  const app = new TestApp();
  const title = 'x'.repeat(300_000);
  const args = { message: { text: 'Hello' }, title, agent: 'claude' };
  const until = app.clock.now() + 1000;
  const order = { id: 'a', to: network.harbour, name: 'session.open', args, until };
  expect(app.code('command.send', order)).toBe('bad_request');
  expect(app.entries()).toEqual([]);
});

test.each([
  ['plain letters', 'x'.repeat(280_000)],
  ['signs of three bytes', '\u20AC'.repeat(100_000)],
  ['signs of two halves', '\u{1F33B}'.repeat(80_000)],
  ['signs of two halves after a letter', `a${'\u{1F33B}'.repeat(80_000)}`],
])('cuts a long text of %s to what an entry holds', (_name, text) => {
  const app = new TestApp();
  say(app, text);
  const message = first(app.bodies('msg.user'));
  expect(new TextEncoder().encode(message.text).length).toBeLessThanOrEqual(200_000);
  expect(message.text.length).toBeGreaterThan(40_000);
  expect(message.text.isWellFormed()).toBe(true);
  expect(message.whole).toBeTypeOf('string');
});

test('a short text is not cut, and one that nobody knows is not found', () => {
  const app = new TestApp();
  say(app, 'Short');
  expect(app.bodies('msg.user')).toMatchObject([{ text: 'Short', whole: null }]);
  expect(app.code('detail.get', { sort: 'text', id: 'nobody', from: 0 })).toBe('not_found');
});
