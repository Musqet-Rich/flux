import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const director = `${network.harbour}-director`;

const clear = (app: TestApp): string[] => {
  const id = app.command(director, 'session.clear', {});
  return app.bodies('command.result').flatMap((one) => (one.id === id ? [one.state] : []));
};
const say = (app: TestApp, text: string): string =>
  app.command(director, 'session.send', { message: { text }, mode: 'queue' });

test('it leaves the chat, with a line, and is refused while a turn runs', () => {
  const app = new TestApp();
  say(app, 'Hello');
  expect(clear(app)).toEqual(['refused']);
  app.clock.pass(60_000);
  const before = app.bodies('msg.user').length;
  expect(clear(app)).toEqual(['done']);
  const { state } = app.row(director);
  expect(app.bodies('note').at(-1)).toMatchObject({ history: state?.history?.id });
  expect(app.bodies('msg.user')).toHaveLength(before);
  expect(state).toMatchObject({ doing: 'none', context: null });
  // Nothing is in the new one yet.
  expect(clear(app)).toEqual(['refused']);
  say(app, 'And then this');
  app.clock.pass(60_000);
  expect(clear(app)).toEqual(['done']);
});
