import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const director = `${network.harbour}-director`;

const ask = (app: TestApp, wanted = true): string[] => {
  const id = app.command(director, 'session.compact', { wanted });
  return app.bodies('command.result').flatMap((one) => (one.id === id ? [one.state] : []));
};
const say = (app: TestApp, text: string): string =>
  app.command(director, 'session.send', { message: { text }, mode: 'queue' });

test('it waits for the turn that runs, and comes before the next message', () => {
  const app = new TestApp();
  say(app, 'Hello');
  expect(ask(app)).toEqual(['done']);
  const later = say(app, 'And then this');
  expect(app.row(director).state).toMatchObject({ doing: 'turn', afterTurn: { compact: {} } });
  app.clock.pass(60_000);
  expect(app.row(director).state).toMatchObject({
    doing: 'none',
    afterTurn: null,
    context: 12_000,
    contextCompacted: 12_000,
  });
  const kinds = app.bodies('note').filter(({ text }) => text.startsWith('The context was'));
  expect(kinds).toHaveLength(1);
  expect(app.bodies('msg.user').at(-1)?.id).toBe(later);
});

test('taken back it is not done, and with nothing to take back it is refused', () => {
  const app = new TestApp();
  say(app, 'Hello');
  expect(ask(app, false)).toEqual(['refused']);
  ask(app);
  expect(ask(app, false)).toEqual(['done']);
  app.clock.pass(60_000);
  expect(app.row(director).state).toMatchObject({ doing: 'none', afterTurn: null });
  expect(app.row(director).state?.contextCompacted).not.toBe(12_000);
});

test('Stop ends it, and names the last turn', () => {
  const app = new TestApp();
  say(app, 'Hello');
  app.clock.pass(60_000);
  ask(app);
  expect(app.row(director).state?.doing).toBe('compact');
  expect(ask(app)).toEqual(['refused']);
  const turn = app.row(director).state?.turn?.id;
  const stop = app.command(director, 'session.stop', { turn });
  app.clock.pass(60_000);
  const results = app.bodies('command.result').filter(({ id }) => id === stop);
  expect(results.map(({ state }) => state)).toEqual(['started', 'done']);
  expect(app.row(director).state?.doing).toBe('none');
  expect(app.bodies('note').at(-1)?.text).toContain('was stopped');
});
